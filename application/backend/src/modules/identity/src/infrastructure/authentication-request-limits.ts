import { DrizzleRequestLimiter } from '@pleey/backend-database/limits';
import type { Database } from '@pleey/backend-database/runtime';
import { RequestErrorCode } from '@pleey/domain/errors';
import { APIError } from 'better-auth/api';

/** Supplements the native network limiter without changing native credential/session handling. */
export class AuthenticationRequestLimits {
  private readonly credentials: DrizzleRequestLimiter;
  private readonly recovery: DrizzleRequestLimiter;
  constructor(database: Database, secret: string) {
    this.credentials = new DrizzleRequestLimiter(database, secret, {
      namespace: 'auth-account-v1',
      points: 10,
      durationSeconds: 60,
    });
    this.recovery = new DrizzleRequestLimiter(database, secret, {
      namespace: 'auth-recovery-v1',
      points: 3,
      durationSeconds: 300,
    });
  }

  async assert(path: string, subject: string | undefined): Promise<void> {
    if (!subject) return;
    const limiter = path === '/request-password-reset' ? this.recovery : this.credentials;
    let result: Awaited<ReturnType<DrizzleRequestLimiter['consume']>>;
    try {
      result = await limiter.consume(subject.trim().toLowerCase());
    } catch {
      throw new APIError('SERVICE_UNAVAILABLE', {
        code: RequestErrorCode.LIMIT_UNAVAILABLE,
        message: RequestErrorCode.LIMIT_UNAVAILABLE,
      });
    }
    if (!result.allowed)
      throw new APIError(
        'TOO_MANY_REQUESTS',
        {
          code: RequestErrorCode.RATE_LIMITED,
          message: RequestErrorCode.RATE_LIMITED,
          retryAfterSeconds: result.retryAfterSeconds,
        },
        { 'Retry-After': String(result.retryAfterSeconds), 'X-Retry-After': String(result.retryAfterSeconds) },
      );
  }
}
