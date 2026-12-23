import { getCurrentAuthEndpointContext } from '@better-auth/core/context';
import type { Database, DatabaseTransaction } from '@pleey/backend-database/runtime';
import * as schema from '@pleey/backend-database/schema';
import {
  APIError,
  type BetterAuthOptions,
  type DBAdapter,
  type DBAdapterInstance,
  type DBTransactionAdapter,
  type Where,
} from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { and, count, eq, inArray, isNull, sql } from 'drizzle-orm';
import { AccountRole } from '../domain/enums/account-role.js';
import { AuthenticationMutationErrorCode } from '../domain/enums/authentication-mutation-error-code.js';
import { AuthenticationMutationError } from '../domain/errors/authentication-mutation.error.js';
import {
  AuthenticationMutationKind,
  AuthenticationMutationPolicy,
  AuthenticationRecordKind,
} from '../domain/services/authentication-mutation-policy.js';

interface NativeMutation {
  readonly model: string;
  readonly where?: Where[];
  readonly data?: Record<string, unknown>;
  readonly update?: Record<string, unknown>;
  readonly set?: Record<string, unknown>;
}

/**
 * Preserve native CRUD, token consumption and schema mapping. Only Pleey's cross-operation
 * locking and administrator/retirement invariants surround the public adapter operations.
 */
export function guardedAuthenticationDatabase(
  database: Database,
  policy: AuthenticationMutationPolicy,
): DBAdapterInstance {
  return (options: BetterAuthOptions) => {
    const bind = (transaction?: DatabaseTransaction): DBAdapter => {
      const executor = transaction ?? database;
      const native = drizzleAdapter(executor, { provider: 'pg', schema, transaction: true })(options);
      const original = { ...native };
      const perform = <T>(
        mutation: NativeMutation,
        kind: AuthenticationMutationKind,
        effect: (adapter: DBAdapter) => Promise<T>,
      ): Promise<T> => {
        const run = async (transaction: DatabaseTransaction, adapter: DBAdapter) => {
          const decision = await guardNativeMutation(transaction, adapter, mutation, kind, policy);
          const result = await effect(adapter);
          if (decision.revokeSessions) {
            // Native Admin suspension issues these as separate calls. Enlist revocation in the
            // same transaction so a later callback failure cannot leave a suspended user's sessions.
            const ids = await mutationIdentityIds(adapter, mutation, kind);
            for (const id of ids)
              await adapter.deleteMany({ model: 'session', where: [{ field: 'userId', value: id }] });
          }
          return result;
        };
        if (transaction) return run(transaction, original);
        return database.transaction((transaction) =>
          run(transaction, drizzleAdapter(transaction, { provider: 'pg', schema, transaction: true })(options)),
        );
      };
      // Mutating the instance retains native adapter symbols, including its schema qualification.
      return Object.assign(native, {
        create: ((input) =>
          perform(input, AuthenticationMutationKind.CREATE, (adapter) =>
            adapter.create(input),
          )) satisfies DBAdapter['create'],
        update: ((input) =>
          perform(input, AuthenticationMutationKind.UPDATE, (adapter) =>
            adapter.update(input),
          )) satisfies DBAdapter['update'],
        updateMany: ((input) =>
          perform(input, AuthenticationMutationKind.UPDATE, (adapter) =>
            adapter.updateMany(input),
          )) satisfies DBAdapter['updateMany'],
        delete: ((input) =>
          perform(input, AuthenticationMutationKind.DELETE, (adapter) =>
            adapter.delete(input),
          )) satisfies DBAdapter['delete'],
        deleteMany: ((input) =>
          perform(input, AuthenticationMutationKind.DELETE, (adapter) =>
            adapter.deleteMany(input),
          )) satisfies DBAdapter['deleteMany'],
        consumeOne: ((input) =>
          perform(input, AuthenticationMutationKind.CONSUME, (adapter) =>
            adapter.consumeOne(input),
          )) satisfies DBAdapter['consumeOne'],
        incrementOne: ((input) =>
          perform(input, AuthenticationMutationKind.UPDATE, (adapter) =>
            adapter.incrementOne(input),
          )) satisfies DBAdapter['incrementOne'],
        transaction: <T>(callback: (adapter: DBTransactionAdapter) => Promise<T>): Promise<T> =>
          executor.transaction((transaction) => callback(bind(transaction))),
      });
    };
    return bind();
  };
}

async function guardNativeMutation(
  transaction: DatabaseTransaction,
  native: DBAdapter,
  mutation: NativeMutation,
  kind: AuthenticationMutationKind,
  policy: AuthenticationMutationPolicy,
): Promise<{ readonly revokeSessions: boolean }> {
  const { model } = mutation;
  if (model === 'verification' && kind === AuthenticationMutationKind.CONSUME) {
    const verification = await native.findOne<{ identifier: string; value: string }>({
      model,
      where: mutation.where ?? [],
    });
    if (verification?.identifier.startsWith('reset-password:')) {
      // Reset consumes its proof before changing a credential. Use the same user-first order as
      // revocation and delivery acceptance rather than holding a proof row while waiting for a user.
      await transaction
        .select({ id: schema.users.id })
        .from(schema.users)
        .where(eq(schema.users.id, verification.value))
        .for('update');
    }
    return { revokeSessions: false };
  }
  if (!Object.values(AuthenticationRecordKind).includes(model as AuthenticationRecordKind))
    return { revokeSessions: false };
  const values = mutation.data ?? mutation.update ?? mutation.set ?? {};
  const endpoint = getCurrentAuthEndpointContext();
  const actor = endpoint.context.session;
  const request = {
    record: model as AuthenticationRecordKind,
    kind,
    values,
    administering: endpoint.path?.startsWith('/admin/') === true,
    localBootstrap: endpoint.path === '/admin/create-user' && !endpoint.headers && !endpoint.request,
  };
  let installationExists = true;
  if (policy.requiresAdministrationLock(request)) {
    const [installation] = await transaction
      .select({ id: schema.installationState.id })
      .from(schema.installationState)
      .where(eq(schema.installationState.id, 1))
      .for('update');
    installationExists = Boolean(installation);
  }
  const identities = await mutationIdentityIds(native, mutation, kind);
  const lockIds = [...new Set([...identities, ...(actor ? [actor.user.id] : [])])].sort();
  const locked =
    lockIds.length === 0
      ? []
      : await transaction
          .select()
          .from(schema.users)
          .where(inArray(schema.users.id, lockIds))
          .orderBy(schema.users.id)
          .for('update');
  const [session] = actor
    ? await transaction
        .select({ id: schema.authSessions.id })
        .from(schema.authSessions)
        .where(
          and(
            eq(schema.authSessions.id, actor.session.id),
            eq(schema.authSessions.userId, actor.user.id),
            sql`${schema.authSessions.expiresAt} > clock_timestamp()`,
          ),
        )
    : [];
  const [administrators] =
    !actor && request.administering
      ? await transaction
          .select({ total: count() })
          .from(schema.users)
          .where(sql`${AccountRole.ADMINISTRATOR} = ANY(string_to_array(${schema.users.role}, ','))`)
      : [];
  const retiring = identities.length
    ? await transaction
        .select({ id: schema.identityRetirements.userId })
        .from(schema.identityRetirements)
        .where(inArray(schema.identityRetirements.userId, identities))
    : [];
  const [enabled] = policy.changesAdministration(request)
    ? await transaction
        .select({ total: count() })
        .from(schema.users)
        .where(
          and(
            sql`${AccountRole.ADMINISTRATOR} = ANY(string_to_array(${schema.users.role}, ','))`,
            eq(schema.users.banned, false),
            eq(schema.users.isAnonymous, false),
            isNull(schema.users.deletedAt),
          ),
        )
    : [];
  try {
    const decision = policy.decide(request, {
      installationExists,
      actor: actor ? { userId: actor.user.id, sessionValid: Boolean(session) } : null,
      users: locked,
      targetIds: identities,
      retiringIds: retiring.map((item) => item.id),
      administratorCount: administrators?.total ?? 0,
      enabledAdministratorCount: enabled?.total ?? 0,
    });
    for (const userId of decision.invalidateRecoveryFor)
      await native.deleteMany({
        model: 'verification',
        where: [
          { field: 'value', value: userId },
          { field: 'identifier', operator: 'starts_with', value: 'reset-password:' },
        ],
      });
    return decision;
  } catch (error) {
    if (!(error instanceof AuthenticationMutationError)) throw error;
    const status = nativeRejectionStatus(error.code, request.administering && !actor);
    throw new APIError(status, { code: error.code, message: error.code });
  }
}

function nativeRejectionStatus(code: AuthenticationMutationErrorCode, unauthenticatedAdministration: boolean) {
  switch (code) {
    case AuthenticationMutationErrorCode.INSTALLATION_NOT_READY:
      return 'SERVICE_UNAVAILABLE';
    case AuthenticationMutationErrorCode.SESSION_REVOKED:
    case AuthenticationMutationErrorCode.IDENTITY_RETIRED:
      return 'UNAUTHORIZED';
    case AuthenticationMutationErrorCode.ADMINISTRATOR_REQUIRED:
      return unauthenticatedAdministration ? 'UNAUTHORIZED' : 'FORBIDDEN';
    case AuthenticationMutationErrorCode.EXPLICIT_REACTIVATION_REQUIRED:
      return 'BAD_REQUEST';
    case AuthenticationMutationErrorCode.LAST_ENABLED_ADMINISTRATOR:
      return 'CONFLICT';
    default:
      return 'FORBIDDEN';
  }
}

async function mutationIdentityIds(native: DBAdapter, mutation: NativeMutation, kind: string): Promise<string[]> {
  if (kind === AuthenticationMutationKind.CREATE) {
    const userId = mutation.data?.userId;
    return typeof userId === 'string' ? [userId] : [];
  }
  const direct = mutation.where?.find((clause) => clause.field === 'userId' && (clause.operator ?? 'eq') === 'eq');
  if (direct && typeof direct.value === 'string' && mutation.where?.every((clause) => clause.connector !== 'OR'))
    return [direct.value];
  const result = new Set<string>();
  // Bulk session revocation may exceed the adapter's default page size.
  for (let offset = 0; ; offset += 100) {
    const rows = await native.findMany<{ id: string; userId?: string }>({
      model: mutation.model,
      where: mutation.where,
      select: mutation.model === 'user' ? ['id'] : ['id', 'userId'],
      limit: 100,
      offset,
      sortBy: { field: 'id', direction: 'asc' },
    });
    for (const row of rows) {
      const id = mutation.model === 'user' ? row.id : row.userId;
      if (id) result.add(id);
    }
    if (rows.length < 100) return [...result].sort();
  }
}
