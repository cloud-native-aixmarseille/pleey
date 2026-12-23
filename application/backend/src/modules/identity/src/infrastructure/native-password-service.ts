import { OperationalError } from '@pleey/backend-primitives/errors';
import { isPasswordInputValid } from '@pleey/domain/identity';
import { hashPassword, verifyPassword } from 'better-auth/crypto';
import PQueue from 'p-queue';
import { PasswordService } from '../domain/services/password-service.js';

/** Uses the native scrypt format with a bounded process-wide work budget. */
export class NativePasswordService extends PasswordService {
  private readonly queue: PQueue;

  constructor(
    concurrency = 2,
    private readonly maximumQueued = 256,
  ) {
    super();
    if (!Number.isInteger(concurrency) || concurrency < 1 || !Number.isInteger(maximumQueued) || maximumQueued < 1)
      throw new OperationalError('INVALID_PASSWORD_HASHING_BUDGET');
    this.queue = new PQueue({ concurrency });
  }

  hash(password: string): Promise<string> {
    if (!this.isValidPassword(password)) return Promise.reject(new Error('INVALID_PASSWORD_INPUT'));
    return this.run(() => hashPassword(password));
  }

  compare(password: string, hash: string): Promise<boolean> {
    if (!this.isValidPassword(password)) return Promise.resolve(false);
    return this.run(() => verifyPassword({ password, hash }));
  }

  isValidPassword(password: string): boolean {
    return isPasswordInputValid(password);
  }

  private run<T>(operation: () => Promise<T>): Promise<T> {
    if (this.queue.size >= this.maximumQueued) return Promise.reject(new Error('PASSWORD_HASHING_BUSY'));
    // Do not release capacity on a caller timeout while native crypto is still running.
    return this.queue.add(operation);
  }
}
