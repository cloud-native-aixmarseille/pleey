import { AccountRole } from '../enums/account-role.js';
import { AuthenticationMutationErrorCode } from '../enums/authentication-mutation-error-code.js';
import { AuthenticationMutationError } from '../errors/authentication-mutation.error.js';
import { AdministratorPolicy } from './administrator-policy.js';

export enum AuthenticationRecordKind {
  USER = 'user',
  SESSION = 'session',
  ACCOUNT = 'account',
}
export enum AuthenticationMutationKind {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  CONSUME = 'consume',
}
interface AuthenticationMutation {
  readonly record: AuthenticationRecordKind;
  readonly kind: AuthenticationMutationKind;
  readonly values: Readonly<Record<string, unknown>>;
  readonly administering: boolean;
  readonly localBootstrap: boolean;
}
interface AuthenticationUser {
  readonly id: string;
  readonly email: string;
  readonly role: string;
  readonly banned: boolean;
  readonly deletedAt: Date | null;
  readonly isAnonymous: boolean;
}
interface AuthenticationMutationFacts {
  readonly installationExists: boolean;
  readonly actor: { readonly userId: string; readonly sessionValid: boolean } | null;
  readonly users: readonly AuthenticationUser[];
  readonly targetIds: readonly string[];
  readonly retiringIds: readonly string[];
  readonly administratorCount: number;
  readonly enabledAdministratorCount: number;
}

/** Pleey's identity invariants, evaluated with the adapter's locked native facts. */
export class AuthenticationMutationPolicy {
  constructor(private readonly administrators: AdministratorPolicy) {}

  requiresAdministrationLock(request: AuthenticationMutation): boolean {
    return request.administering || this.changesAdministration(request);
  }

  decide(request: AuthenticationMutation, facts: AuthenticationMutationFacts) {
    const { record, kind, values, administering } = request;
    if (
      kind === AuthenticationMutationKind.UPDATE &&
      record !== AuthenticationRecordKind.USER &&
      ('userId' in values || 'id' in values)
    )
      throw new AuthenticationMutationError(AuthenticationMutationErrorCode.IDENTITY_REASSIGNMENT_FORBIDDEN);
    if (record === AuthenticationRecordKind.USER && kind === AuthenticationMutationKind.DELETE)
      throw new AuthenticationMutationError(AuthenticationMutationErrorCode.ACCOUNT_DELETION_DISABLED);
    if (this.requiresAdministrationLock(request) && !facts.installationExists)
      throw new AuthenticationMutationError(AuthenticationMutationErrorCode.INSTALLATION_NOT_READY);
    const actor = facts.actor && facts.users.find((user) => user.id === facts.actor?.userId);
    if (facts.actor) {
      if (!actor || actor.banned || actor.deletedAt || !facts.actor.sessionValid)
        throw new AuthenticationMutationError(AuthenticationMutationErrorCode.SESSION_REVOKED);
      if (administering && !this.administrators.isEnabled(actor))
        throw new AuthenticationMutationError(AuthenticationMutationErrorCode.ADMINISTRATOR_REQUIRED);
    } else if (administering) {
      const firstAdministrator =
        request.localBootstrap && facts.administratorCount === 0 && values.role === AccountRole.ADMINISTRATOR;
      const bootstrapCredential =
        request.localBootstrap &&
        record === AuthenticationRecordKind.ACCOUNT &&
        kind === AuthenticationMutationKind.CREATE &&
        facts.users.length === 1 &&
        facts.users[0].role === AccountRole.ADMINISTRATOR &&
        facts.administratorCount === 1;
      if (!firstAdministrator && !bootstrapCredential)
        throw new AuthenticationMutationError(AuthenticationMutationErrorCode.ADMINISTRATOR_REQUIRED);
    }
    if (record === AuthenticationRecordKind.USER && kind === AuthenticationMutationKind.CREATE) {
      if (
        !administering &&
        typeof values.role === 'string' &&
        values.role.split(',').includes(AccountRole.ADMINISTRATOR)
      )
        throw new AuthenticationMutationError(AuthenticationMutationErrorCode.ADMINISTRATOR_REQUIRED);
      if (values.isAnonymous === true && values.role !== undefined && values.role !== AccountRole.USER)
        throw new AuthenticationMutationError(AuthenticationMutationErrorCode.GUEST_ADMINISTRATION_FORBIDDEN);
      if (administering && values.emailVerified === true)
        throw new AuthenticationMutationError(AuthenticationMutationErrorCode.MAILBOX_PROOF_REQUIRED);
    }
    const current = facts.users.filter((user) => facts.targetIds.includes(user.id));
    if (facts.targetIds.length && kind !== AuthenticationMutationKind.DELETE) {
      if (
        facts.retiringIds.length ||
        current.length !== facts.targetIds.length ||
        current.some((user) => user.deletedAt !== null)
      )
        throw new AuthenticationMutationError(AuthenticationMutationErrorCode.IDENTITY_RETIRED);
      if (record === AuthenticationRecordKind.SESSION && current.some((user) => user.banned))
        throw new AuthenticationMutationError(AuthenticationMutationErrorCode.USER_BANNED);
      if (record === AuthenticationRecordKind.ACCOUNT && current.some((user) => user.isAnonymous))
        throw new AuthenticationMutationError(AuthenticationMutationErrorCode.GUEST_ACCOUNT_MUTATION_FORBIDDEN);
    }
    if (this.changesAdministration(request) && facts.targetIds.length) {
      if (values.banExpires instanceof Date)
        throw new AuthenticationMutationError(AuthenticationMutationErrorCode.EXPLICIT_REACTIVATION_REQUIRED);
      if (current.some((user) => user.isAnonymous))
        throw new AuthenticationMutationError(AuthenticationMutationErrorCode.GUEST_ADMINISTRATION_FORBIDDEN);
      let remaining = facts.enabledAdministratorCount;
      for (const user of current) {
        const replacement = {
          role: typeof values.role === 'string' ? values.role : user.role,
          banned: typeof values.banned === 'boolean' ? values.banned : user.banned,
          isAnonymous: typeof values.isAnonymous === 'boolean' ? values.isAnonymous : user.isAnonymous,
          deletedAt: values.deletedAt instanceof Date ? values.deletedAt : user.deletedAt,
        };
        if (!this.administrators.mayChange(user, replacement, remaining))
          throw new AuthenticationMutationError(AuthenticationMutationErrorCode.LAST_ENABLED_ADMINISTRATOR);
        if (this.administrators.isEnabled(user) && !this.administrators.isEnabled(replacement)) remaining--;
      }
    }
    return {
      revokeSessions:
        record === AuthenticationRecordKind.USER &&
        kind === AuthenticationMutationKind.UPDATE &&
        values.banned === true,
      invalidateRecoveryFor:
        record === AuthenticationRecordKind.USER && typeof values.email === 'string'
          ? current.filter((user) => user.email !== values.email).map((user) => user.id)
          : [],
    };
  }

  changesAdministration(request: AuthenticationMutation): boolean {
    return (
      request.record === AuthenticationRecordKind.USER &&
      request.kind !== AuthenticationMutationKind.CREATE &&
      ['role', 'banned', 'banExpires', 'deletedAt', 'isAnonymous'].some((field) => field in request.values)
    );
  }
}
