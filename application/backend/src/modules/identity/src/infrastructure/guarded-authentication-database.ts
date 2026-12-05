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
import { AdministratorPolicy } from '../domain/services/administrator-policy.js';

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
  administrators: AdministratorPolicy,
): DBAdapterInstance {
  return (options: BetterAuthOptions) => {
    const bind = (transaction?: DatabaseTransaction): DBAdapter => {
      const executor = transaction ?? database;
      const native = drizzleAdapter(executor, { provider: 'pg', schema, transaction: true })(options);
      const original = { ...native };
      const perform = <T>(
        mutation: NativeMutation,
        kind: 'create' | 'update' | 'delete' | 'consume',
        effect: (adapter: DBAdapter) => Promise<T>,
      ): Promise<T> => {
        const run = async (transaction: DatabaseTransaction, adapter: DBAdapter) => {
          await guardNativeMutation(transaction, adapter, mutation, kind, administrators);
          const result = await effect(adapter);
          if (mutation.model === 'user' && mutation.update?.banned === true) {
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
        create: ((input) => perform(input, 'create', (adapter) => adapter.create(input))) satisfies DBAdapter['create'],
        update: ((input) => perform(input, 'update', (adapter) => adapter.update(input))) satisfies DBAdapter['update'],
        updateMany: ((input) =>
          perform(input, 'update', (adapter) => adapter.updateMany(input))) satisfies DBAdapter['updateMany'],
        delete: ((input) => perform(input, 'delete', (adapter) => adapter.delete(input))) satisfies DBAdapter['delete'],
        deleteMany: ((input) =>
          perform(input, 'delete', (adapter) => adapter.deleteMany(input))) satisfies DBAdapter['deleteMany'],
        consumeOne: ((input) =>
          perform(input, 'consume', (adapter) => adapter.consumeOne(input))) satisfies DBAdapter['consumeOne'],
        incrementOne: ((input) =>
          perform(input, 'update', (adapter) => adapter.incrementOne(input))) satisfies DBAdapter['incrementOne'],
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
  kind: 'create' | 'update' | 'delete' | 'consume',
  administrators: AdministratorPolicy,
): Promise<void> {
  const { model } = mutation;
  if (model === 'verification' && kind === 'consume') {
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
    return;
  }
  if (!['user', 'session', 'account'].includes(model)) return;
  const values = mutation.data ?? mutation.update ?? mutation.set ?? {};
  const endpoint = getCurrentAuthEndpointContext();
  const actor = endpoint.context.session;
  const administering = endpoint.path?.startsWith('/admin/') === true;
  if (kind === 'update' && model !== 'user' && ('userId' in values || 'id' in values)) {
    throw new APIError('FORBIDDEN', {
      code: 'IDENTITY_REASSIGNMENT_FORBIDDEN',
      message: 'IDENTITY_REASSIGNMENT_FORBIDDEN',
    });
  }
  if (model === 'user' && kind === 'delete') {
    // Guest retirement uses its guarded canonical persistence operation; account deletion is not exposed.
    throw new APIError('FORBIDDEN', { code: 'ACCOUNT_DELETION_DISABLED', message: 'ACCOUNT_DELETION_DISABLED' });
  }
  const changesAdministration =
    model === 'user' &&
    kind !== 'create' &&
    ['role', 'banned', 'banExpires', 'deletedAt', 'isAnonymous'].some((field) => field in values);
  if (changesAdministration || administering) {
    const [installation] = await transaction
      .select({ id: schema.installationState.id })
      .from(schema.installationState)
      .where(eq(schema.installationState.id, 1))
      .for('update');
    if (!installation)
      throw new APIError('SERVICE_UNAVAILABLE', { code: 'INSTALLATION_NOT_READY', message: 'INSTALLATION_NOT_READY' });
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
  if (actor) {
    const user = locked.find((user) => user.id === actor.user.id);
    const [session] = await transaction
      .select({ id: schema.authSessions.id })
      .from(schema.authSessions)
      .where(
        and(
          eq(schema.authSessions.id, actor.session.id),
          eq(schema.authSessions.userId, actor.user.id),
          sql`${schema.authSessions.expiresAt} > clock_timestamp()`,
        ),
      );
    if (!user || user.banned || user.deletedAt || !session) {
      throw new APIError('UNAUTHORIZED', { code: 'SESSION_REVOKED', message: 'SESSION_REVOKED' });
    }
    if (administering && !administrators.isEnabled(user)) {
      throw new APIError('FORBIDDEN', { code: 'ADMINISTRATOR_REQUIRED', message: 'ADMINISTRATOR_REQUIRED' });
    }
  } else if (administering) {
    const [{ total }] = await transaction
      .select({ total: count() })
      .from(schema.users)
      .where(sql`'admin' = ANY(string_to_array(${schema.users.role}, ','))`);
    // The only unauthenticated native admin operation is first-administrator bootstrap from
    // the local official CLI. HTTP always carries headers/request and cannot use this exception.
    if (
      endpoint.path !== '/admin/create-user' ||
      endpoint.headers ||
      endpoint.request ||
      total !== 0 ||
      values.role !== 'admin'
    ) {
      // Creating the credential for the just-created bootstrap user is in the same native transaction.
      const bootstrapAccount =
        model === 'account' &&
        kind === 'create' &&
        endpoint.path === '/admin/create-user' &&
        !endpoint.headers &&
        !endpoint.request &&
        locked.length === 1 &&
        locked[0].role === 'admin' &&
        total === 1;
      if (!bootstrapAccount)
        throw new APIError('UNAUTHORIZED', { code: 'ADMINISTRATOR_REQUIRED', message: 'ADMINISTRATOR_REQUIRED' });
    }
  }
  if (model === 'user' && kind === 'create') {
    if (!administering && typeof values.role === 'string' && values.role.split(',').includes('admin')) {
      throw new APIError('FORBIDDEN', { code: 'ADMINISTRATOR_REQUIRED', message: 'ADMINISTRATOR_REQUIRED' });
    }
    if (values.isAnonymous === true && values.role !== undefined && values.role !== 'user') {
      throw new APIError('FORBIDDEN', {
        code: 'GUEST_ADMINISTRATION_FORBIDDEN',
        message: 'GUEST_ADMINISTRATION_FORBIDDEN',
      });
    }
    if (administering && values.emailVerified === true) {
      throw new APIError('FORBIDDEN', { code: 'MAILBOX_PROOF_REQUIRED', message: 'MAILBOX_PROOF_REQUIRED' });
    }
    return;
  }
  if (identities.length === 0) return;
  const current = locked.filter((user) => identities.includes(user.id));
  if (kind !== 'delete') {
    const retiring = await transaction
      .select({ id: schema.identityRetirements.userId })
      .from(schema.identityRetirements)
      .where(inArray(schema.identityRetirements.userId, identities));
    if (
      retiring.length > 0 ||
      current.length !== identities.length ||
      current.some((user) => user.deletedAt !== null)
    ) {
      throw new APIError('UNAUTHORIZED', { code: 'IDENTITY_RETIRED', message: 'IDENTITY_RETIRED' });
    }
    if (model === 'session' && current.some((user) => user.banned)) {
      throw new APIError('FORBIDDEN', { code: 'USER_BANNED', message: 'USER_BANNED' });
    }
    if (model === 'account' && current.some((user) => user.isAnonymous)) {
      throw new APIError('FORBIDDEN', {
        code: 'GUEST_ACCOUNT_MUTATION_FORBIDDEN',
        message: 'GUEST_ACCOUNT_MUTATION_FORBIDDEN',
      });
    }
  }
  if (changesAdministration) {
    if (values.banExpires instanceof Date) {
      throw new APIError('BAD_REQUEST', {
        code: 'EXPLICIT_REACTIVATION_REQUIRED',
        message: 'EXPLICIT_REACTIVATION_REQUIRED',
      });
    }
    if (current.some((user) => user.isAnonymous)) {
      throw new APIError('FORBIDDEN', {
        code: 'GUEST_ADMINISTRATION_FORBIDDEN',
        message: 'GUEST_ADMINISTRATION_FORBIDDEN',
      });
    }
    const [{ total }] = await transaction
      .select({ total: count() })
      .from(schema.users)
      .where(
        and(
          sql`'admin' = ANY(string_to_array(${schema.users.role}, ','))`,
          eq(schema.users.banned, false),
          eq(schema.users.isAnonymous, false),
          isNull(schema.users.deletedAt),
        ),
      );
    let remaining = total;
    for (const user of current) {
      const replacement = {
        role: typeof values.role === 'string' ? values.role : user.role,
        banned: typeof values.banned === 'boolean' ? values.banned : user.banned,
        isAnonymous: typeof values.isAnonymous === 'boolean' ? values.isAnonymous : user.isAnonymous,
        deletedAt: values.deletedAt instanceof Date ? values.deletedAt : user.deletedAt,
      };
      if (!administrators.mayChange(user, replacement, remaining)) {
        throw new APIError('CONFLICT', { code: 'LAST_ENABLED_ADMINISTRATOR', message: 'LAST_ENABLED_ADMINISTRATOR' });
      }
      if (administrators.isEnabled(user) && !administrators.isEnabled(replacement)) remaining--;
    }
  }
  if (model === 'user' && typeof values.email === 'string') {
    for (const user of current) {
      if (user.email === values.email) continue;
      await native.deleteMany({
        model: 'verification',
        where: [
          { field: 'value', value: user.id },
          { field: 'identifier', operator: 'starts_with', value: 'reset-password:' },
        ],
      });
    }
  }
}

async function mutationIdentityIds(native: DBAdapter, mutation: NativeMutation, kind: string): Promise<string[]> {
  if (kind === 'create') {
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
