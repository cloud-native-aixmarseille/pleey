import { OrganizationErrorCode } from '../enums/organization-error-code.enum.js';
import { OrganizationError } from './organization.error.js';

export class OrganizationNameAlreadyExistsError extends OrganizationError {
  constructor(context?: Record<string, unknown>) {
    super(OrganizationErrorCode.ORGANIZATION_NAME_ALREADY_EXISTS, context);
  }
}
