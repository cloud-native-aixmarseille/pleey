import type { RecoveryToken } from '../../../domain/ports/recovery-token.js';
import { CryptoRecoveryToken } from '../../../infrastructure/services/crypto-recovery-token.js';

export const createRecoveryTokenAdapter = (): RecoveryToken => new CryptoRecoveryToken();
