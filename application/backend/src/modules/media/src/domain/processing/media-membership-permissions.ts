import type { OrganizationRole } from '@pleey/domain/organization';

/** A locked membership snapshot, translated by the owning workspace module. */
export interface MediaMembershipFacts {
  readonly id: string;
  readonly organizationId: string;
  readonly userId: string;
  readonly role: OrganizationRole;
  readonly username: string;
  readonly joinedAt: Date;
}
export abstract class MediaMembershipPermissions {
  abstract canManageOrganization(member: MediaMembershipFacts): boolean;
}
