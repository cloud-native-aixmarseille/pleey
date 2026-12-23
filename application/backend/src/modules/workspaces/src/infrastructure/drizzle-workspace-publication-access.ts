import { Injectable } from '@nestjs/common';
import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
import { organizationMembers, organizations, projects } from '@pleey/backend-database/schema';
import { DrizzleAccountAccess } from '@pleey/backend-identity/persistence';
import type { UserId } from '@pleey/domain/identity';
import type { OrganizationId, OrganizationMemberId, OrganizationRole } from '@pleey/domain/organization';
import { and, eq } from 'drizzle-orm';
import { OrganizationMember } from '../domain/organizations/entities/organization-member.js';
import { WorkspacePublicationPolicy } from '../domain/organizations/services/workspace-publication-policy.js';
@Injectable()
export class DrizzleWorkspacePublicationAccess {
  constructor(
    private readonly accounts: DrizzleAccountAccess,
    private readonly policy: WorkspacePublicationPolicy,
  ) {}
  async requireProjectAccess(transaction: DatabaseTransaction, projectId: string, userId: string): Promise<void> {
    const access = await this.lockProject(transaction, projectId, userId);
    this.policy.assertProjectAccess(access.allowed, projectId, userId);
  }

  async lockProject(
    transaction: DatabaseTransaction,
    projectId: string,
    userId: string,
    expectedOrganization?: string,
  ) {
    const [initial] = await transaction.select().from(projects).where(eq(projects.id, projectId));
    const organizationId = expectedOrganization ?? initial?.organizationId;
    if (!organizationId) return { organizationId: null, allowed: false };
    const access = await this.lock(transaction, organizationId, userId);
    // Re-read after the organization lock shared with relocation and deletion.
    const [current] = await transaction.select().from(projects).where(eq(projects.id, projectId));
    return { organizationId, allowed: this.policy.projectAllowed(access.allowed, organizationId, current) };
  }
  async lock(transaction: DatabaseTransaction, organizationId: string, userId: string) {
    // Match default workspace provisioning during sign-in. Lock the account before the organization.
    const registered = await this.accounts.registered(transaction, userId);
    const [organization] = await transaction
      .select({ deletedAt: organizations.deletedAt })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .for('update');
    const [row] = await transaction
      .select()
      .from(organizationMembers)
      .where(and(eq(organizationMembers.organizationId, organizationId), eq(organizationMembers.userId, userId)))
      .for('share');
    const member =
      row && !row.deletedAt
        ? new OrganizationMember(
            row.id as OrganizationMemberId,
            organizationId as OrganizationId,
            userId as UserId,
            '',
            row.role as OrganizationRole,
            row.joinedAt,
          )
        : null;
    return this.policy.resolve(Boolean(organization && !organization.deletedAt), registered, member);
  }
}
