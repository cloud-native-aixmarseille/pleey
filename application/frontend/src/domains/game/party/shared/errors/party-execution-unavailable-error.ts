import { DomainError } from '../../../../shared/errors/domain-error';
import { PARTY_MANAGEMENT_ERROR_DEFINITIONS, PartyManagementErrorCode } from './party-management-error-code';

/** Current authority is temporarily unreachable; the existing attachment may be retried. */
export class PartyExecutionUnavailableError extends DomainError<PartyManagementErrorCode> {
  constructor(context: Record<string, unknown>) {
    super(PARTY_MANAGEMENT_ERROR_DEFINITIONS[PartyManagementErrorCode.CONNECTION_LOST], context);
  }
}
