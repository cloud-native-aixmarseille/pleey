import { createHmac, hkdfSync } from 'node:crypto';
import { RateLimiterDrizzle, RateLimiterRes } from 'rate-limiter-flexible';
import type { Database } from '../database.js';
import { requestLimits } from '../schema.js';

class RequestLimitUnavailableError extends Error {
  constructor() {
    super('REQUEST_LIMIT_UNAVAILABLE');
  }
}

interface RequestLimitRule {
  readonly namespace: string;
  readonly points: number;
  readonly durationSeconds: number;
}

interface RequestLimitResult {
  readonly allowed: boolean;
  readonly retryAfterSeconds: number;
}

/** Native atomic counters; transport code supplies already validated identities and policy. */
export class DrizzleRequestLimiter {
  private readonly limiter: RateLimiterDrizzle;
  private readonly key: Buffer;
  constructor(database: Database, secret: string, rule: RequestLimitRule) {
    if (
      Buffer.byteLength(secret, 'utf8') < 32 ||
      !/^[a-z0-9-]+$/.test(rule.namespace) ||
      !Number.isSafeInteger(rule.points) ||
      rule.points < 1 ||
      !Number.isSafeInteger(rule.durationSeconds) ||
      rule.durationSeconds < 1
    )
      throw new Error('INVALID_REQUEST_LIMIT_CONFIGURATION');
    // Derive a purpose-bound subkey so the shared authentication secret is never used directly as a lookup-key HMAC key.
    this.key = Buffer.from(hkdfSync('sha256', secret, '', `request-limit:${rule.namespace}`, 32));
    this.limiter = new RateLimiterDrizzle({
      storeClient: database,
      schema: requestLimits,
      keyPrefix: rule.namespace,
      points: rule.points,
      duration: rule.durationSeconds,
      clearExpiredByTimeout: false,
    });
  }

  async consume(subject: string): Promise<RequestLimitResult> {
    const key = createHmac('sha256', this.key).update(subject).digest('hex');
    try {
      await this.limiter.consume(key);
      return { allowed: true, retryAfterSeconds: 0 };
    } catch (error) {
      if (error instanceof RateLimiterRes)
        return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(error.msBeforeNext / 1000)) };
      // Neither store errors nor the input identifier may escape the infrastructure boundary.
      throw new RequestLimitUnavailableError();
    }
  }
}
