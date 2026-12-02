import { OrganizationErrorCode } from '../enums/organization-error-code.enum.js';
import { OrganizationError } from './organization.error.js';

export class InsufficientPermissionsError extends OrganizationError {
  constructor(context?: Record<string, unknown>) {
    super(OrganizationErrorCode.INSUFFICIENT_PERMISSIONS, context);
  }
}
