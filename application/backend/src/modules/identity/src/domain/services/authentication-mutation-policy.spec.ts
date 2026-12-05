import { describe, expect, it } from 'vitest';
import { AuthenticationMutationFixture } from '../../test-utils/fixtures/unit/authentication-mutation.fixture.js';
import { AccountRole } from '../enums/account-role.js';
import { AuthenticationMutationErrorCode } from '../enums/authentication-mutation-error-code.js';
import { AdministratorPolicy } from './administrator-policy.js';
import { AuthenticationMutationPolicy } from './authentication-mutation-policy.js';

describe('AuthenticationMutationPolicy', () => {
  it('protects the last enabled administrator across a bulk mutation', () => {
    // Arrange
    const fixture = new AuthenticationMutationFixture();
    const policy = new AuthenticationMutationPolicy(new AdministratorPolicy());
    // Act + Assert
    expect(() => policy.decide(fixture.request(), fixture.facts())).toThrow(
      AuthenticationMutationErrorCode.LAST_ENABLED_ADMINISTRATOR,
    );
  });
  it('revokes sessions and invalidates recovery only for accounts whose mailbox changes', () => {
    // Arrange
    const fixture = new AuthenticationMutationFixture();
    const policy = new AuthenticationMutationPolicy(new AdministratorPolicy());
    const facts = fixture.facts({
      users: [fixture.user('first'), fixture.user('second', { role: AccountRole.USER })],
      targetIds: ['second'],
      enabledAdministratorCount: 1,
    });
    // Act
    const decision = policy.decide(fixture.request({ values: { banned: true, email: 'new@example.test' } }), facts);
    // Assert
    expect(decision).toEqual({ revokeSessions: true, invalidateRecoveryFor: ['second'] });
  });
});
