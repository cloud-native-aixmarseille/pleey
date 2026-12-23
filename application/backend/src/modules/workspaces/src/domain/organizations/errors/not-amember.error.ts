import { OrganizationErrorCode } from '../enums/organization-error-code.enum.js';
import { OrganizationError } from './organization.error.js';

export class NotAMemberError extends OrganizationError {
  constructor(context?: Record<string, unknown>) {
    super(OrganizationErrorCode.NOT_A_MEMBER, context);
  }
}
