import { OrganizationRole } from '@pleey/domain/organization';

/**
 * DTO for adding a member to an organization
 */
export interface AddMemberDto {
  usernameOrEmail: string;

  role: OrganizationRole;
}
