import type { PasswordResetMessage } from './password-reset-delivery.js';

export const RecoveryMailProvider = Symbol('RecoveryMail');

export interface RecoveryMail {
  send(message: PasswordResetMessage, signal: AbortSignal): Promise<void>;
}
