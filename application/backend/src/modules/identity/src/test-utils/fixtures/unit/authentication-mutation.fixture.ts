import { AccountRole } from '../../../domain/enums/account-role.js';
import {
  AuthenticationMutationKind,
  AuthenticationMutationPolicy,
  AuthenticationRecordKind,
} from '../../../domain/services/authentication-mutation-policy.js';

type Facts = Parameters<AuthenticationMutationPolicy['decide']>[1];
type Request = Parameters<AuthenticationMutationPolicy['decide']>[0];

export class AuthenticationMutationFixture {
  user(id: string, overrides: Partial<Facts['users'][number]> = {}): Facts['users'][number] {
    return {
      id,
      email: `${id}@example.test`,
      role: AccountRole.ADMINISTRATOR,
      banned: false,
      deletedAt: null,
      isAnonymous: false,
      ...overrides,
    };
  }
  facts(overrides: Partial<Facts> = {}): Facts {
    return {
      installationExists: true,
      actor: { userId: 'first', sessionValid: true },
      users: [this.user('first'), this.user('second')],
      targetIds: ['first', 'second'],
      retiringIds: [],
      administratorCount: 2,
      enabledAdministratorCount: 2,
      ...overrides,
    };
  }
  request(overrides: Partial<Request> = {}): Request {
    return {
      record: AuthenticationRecordKind.USER,
      kind: AuthenticationMutationKind.UPDATE,
      values: { banned: true },
      administering: true,
      localBootstrap: false,
      ...overrides,
    };
  }
}
