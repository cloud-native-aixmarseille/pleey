import type { IdentitySessionFacts } from '../../../domain/value-objects/current-identity-sessions.js';

export class IdentitySessionFixture {
  facts(overrides: Partial<IdentitySessionFacts> = {}): IdentitySessionFacts {
    return {
      sessionId: 'session-one',
      user: { id: 'user-one', username: 'Player', isAnonymous: true },
      banned: false,
      deletedAt: null,
      retiring: false,
      expiresAt: new Date(100),
      ...overrides,
    };
  }
}
