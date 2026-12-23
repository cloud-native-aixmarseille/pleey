interface SessionIdentity {
  readonly id: string;
  readonly username: string;
  readonly isAnonymous: boolean;
}

export interface IdentitySessionFacts {
  readonly sessionId: string;
  readonly user: SessionIdentity;
  readonly expiresAt: Date;
  readonly banned: boolean;
  readonly deletedAt: Date | null;
  readonly retiring: boolean;
}

/** Identity-owned snapshot, evaluated again after a consumer's blocking transaction reads. */
export class CurrentIdentitySessions {
  private readonly sessions: ReadonlyMap<string, IdentitySessionFacts>;

  constructor(
    facts: readonly IdentitySessionFacts[],
    private readonly readAtMs: number,
  ) {
    this.sessions = new Map(facts.map((session) => [session.sessionId, session]));
  }

  current(
    identity: { readonly userId: string; readonly sessionId: string },
    nowMs = this.readAtMs,
  ): SessionIdentity | undefined {
    const session = this.sessions.get(identity.sessionId);
    if (!session || session.user.id !== identity.userId || !this.active(session, nowMs)) return undefined;
    return session.user;
  }

  currentUserIds(nowMs: number): ReadonlyMap<string, string> {
    return new Map(
      [...this.sessions.values()]
        .filter((session) => this.active(session, nowMs))
        .map((session) => [session.sessionId, session.user.id]),
    );
  }

  private active(session: IdentitySessionFacts, nowMs: number): boolean {
    return !session.banned && session.deletedAt === null && !session.retiring && session.expiresAt.getTime() > nowMs;
  }
}
