import { ServerError } from '@colyseus/core';
import { DrizzleRequestLimiter } from '@pleey/backend-database/limits';
import type { Database } from '@pleey/backend-database/runtime';
import type { NativeAuthentication } from '@pleey/backend-identity/infrastructure';

export interface RealtimeIdentity {
  readonly userId: string;
  readonly sessionId: string;
}

export class RealtimeSessionAuthentication {
  private readonly connections: DrizzleRequestLimiter;
  constructor(
    private readonly authentication: Pick<NativeAuthentication['api'], 'getSession'>,
    database: Database,
    secret: string,
  ) {
    this.connections = new DrizzleRequestLimiter(database, secret, {
      namespace: 'party-connections-v1',
      points: 60,
      durationSeconds: 60,
    });
  }

  async authenticate(headers: Headers): Promise<RealtimeIdentity | null> {
    const current = await this.authentication.getSession({
      headers,
      query: { disableCookieCache: true, disableRefresh: true },
    });
    if (!current) return null;
    let result: Awaited<ReturnType<DrizzleRequestLimiter['consume']>>;
    try {
      result = await this.connections.consume(current.user.id);
    } catch {
      throw new ServerError(503, 'REQUEST_LIMIT_UNAVAILABLE');
    }
    if (!result.allowed) throw new ServerError(429, 'RATE_LIMITED');
    return { userId: current.user.id, sessionId: current.session.id };
  }
}
