import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { type UserId } from '@pleey/domain/identity';
import { OrganizationRole } from '@pleey/domain/organization';
import type { OrganizationId } from '../../../domain/organizations/entities/organization.js';
import {
  OrganizationMember,
  type OrganizationMemberId,
} from '../../../domain/organizations/entities/organization-member.js';

type OrganizationMemberFixtureParams = {
  id?: OrganizationMemberId;
  organizationId?: OrganizationId;
  userId?: UserId;
  username?: string;
  role?: OrganizationRole;
  joinedAt?: Date;
};

export const createOrganizationMemberFixture = (params: OrganizationMemberFixtureParams = {}): OrganizationMember => {
  return new OrganizationMember(
    params.id ?? backendTestIdentifiers.organizationMember(1),
    params.organizationId ?? backendTestIdentifiers.organization(1),
    params.userId ?? backendTestIdentifiers.user(1),
    params.username ?? 'player1',
    params.role ?? OrganizationRole.MEMBER,
    params.joinedAt ?? new Date(Date.UTC(2025, 0, 1)),
  );
};
