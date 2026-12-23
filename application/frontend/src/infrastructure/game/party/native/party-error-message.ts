import { PartyManagementErrorCode } from '../../../../domains/game/party/shared/errors/party-management-error-code';
import { AuthErrorCode } from '../../../../domains/identity/errors/auth-error-code';
import { isDomainError } from '../../../../domains/shared/errors/domain-error';

export function partyErrorMessage(error: unknown): string | null {
  if (!error) return null;
  if (isDomainError(error) && Object.values(AuthErrorCode).includes(error.code as AuthErrorCode)) return error.code;
  const reason = error instanceof Error && 'reason' in error ? error.reason : null;
  const code =
    reason && typeof reason === 'object' && 'code' in reason
      ? reason.code
      : isDomainError(error)
        ? error.code
        : error instanceof Error
          ? error.message
          : null;
  const messages: Readonly<Record<string, string>> = {
    PLAYER_ALREADY_IN_ACTIVE_PARTY: PartyManagementErrorCode.PLAYER_ALREADY_IN_ACTIVE_PARTY,
    PARTY_COMMAND_NOT_AVAILABLE: PartyManagementErrorCode.PARTY_COMMAND_NOT_AVAILABLE,
    PARTY_NOT_FOUND: PartyManagementErrorCode.PARTY_NOT_FOUND,
    PARTY_PASSWORD_REQUIRED: PartyManagementErrorCode.PARTY_PASSWORD_REQUIRED,
    PARTY_PASSWORD_INVALID: PartyManagementErrorCode.PARTY_PASSWORD_INVALID,
    VALIDATION_FAILED: PartyManagementErrorCode.VALIDATION_FAILED,
    RATE_LIMITED: AuthErrorCode.RATE_LIMITED,
    AUTHENTICATION_REQUIRED: AuthErrorCode.UNAUTHORIZED,
    PARTY_ACCESS_DENIED: PartyManagementErrorCode.JOIN_FAILED,
  };
  return typeof code === 'string'
    ? (messages[code] ?? PartyManagementErrorCode.CONNECTION_LOST)
    : PartyManagementErrorCode.CONNECTION_LOST;
}
