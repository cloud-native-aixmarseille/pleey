import { OrganizationErrorCode } from '../enums/organization-error-code.enum.js';
import { OrganizationError } from './organization.error.js';

export class MemberUserNotFoundError extends OrganizationError {
  constructor(context?: Record<string, unknown>) {
    super(OrganizationErrorCode.MEMBER_USER_NOT_FOUND, context);
  }
}
