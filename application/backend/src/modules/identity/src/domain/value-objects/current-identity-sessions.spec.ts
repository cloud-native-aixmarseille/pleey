import { describe, expect, it } from 'vitest';
import { IdentitySessionFixture } from '../../test-utils/fixtures/unit/identity-session.fixture.js';
import { CurrentIdentitySessions, type IdentitySessionFacts } from './current-identity-sessions.js';

describe('CurrentIdentitySessions', () => {
  it('accepts a guest and rechecks expiry at the final authorization time', () => {
    // Arrange
    const facts = new IdentitySessionFixture().facts();
    const sessions = new CurrentIdentitySessions([facts], 50);
    const identity = { sessionId: facts.sessionId, userId: facts.user.id };
    // Act + Assert
    expect(sessions.current(identity)).toEqual(facts.user);
    expect(sessions.currentUserIds(99).get(facts.sessionId)).toBe(facts.user.id);
    expect(sessions.currentUserIds(100).size).toBe(0);
    expect(sessions.current(identity, 100)).toBeUndefined();
    expect(sessions.current({ ...identity, userId: 'another-user' })).toBeUndefined();
    expect(sessions.current({ ...identity, sessionId: 'missing-session' })).toBeUndefined();
  });

  it.each<Partial<IdentitySessionFacts>>([
    { banned: true },
    { deletedAt: new Date(1) },
    { retiring: true },
    { expiresAt: new Date(49) },
  ])('denies inactive identities for both single and batch consumers: %j', (overrides) => {
    // Arrange
    const facts = new IdentitySessionFixture().facts(overrides);
    const sessions = new CurrentIdentitySessions([facts], 50);
    // Act + Assert
    expect(sessions.current({ sessionId: facts.sessionId, userId: facts.user.id })).toBeUndefined();
    expect(sessions.currentUserIds(50).size).toBe(0);
  });
});
