import { Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { organizationMembers, organizations, projects, users } from '@pleey/backend-database/schema';
import { AccountAccessPolicy } from '@pleey/backend-identity/contracts';
import { OperationalError } from '@pleey/backend-primitives/errors';
import type { UserId } from '@pleey/domain/identity';
import { and, desc, eq, isNull } from 'drizzle-orm';
import type { DefaultWorkspacePersistence } from '../application/ports/default-workspace-persistence.js';

@Injectable()
export class DrizzleDefaultWorkspacePersistence implements DefaultWorkspacePersistence {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    private readonly accounts: AccountAccessPolicy,
  ) {}

  async ensure(
    userId: UserId,
    defaults: Parameters<DefaultWorkspacePersistence['ensure']>[1],
    decide: Parameters<DefaultWorkspacePersistence['ensure']>[2],
  ): Promise<void> {
    await this.database.transaction(async (transaction) => {
      const [user] = await transaction.select().from(users).where(eq(users.id, userId)).for('update');
      const [membership] = await transaction
        .select({ organizationId: organizationMembers.organizationId })
        .from(organizationMembers)
        .innerJoin(organizations, eq(organizationMembers.organizationId, organizations.id))
        .where(
          and(
            eq(organizationMembers.userId, userId),
            isNull(organizationMembers.deletedAt),
            isNull(organizations.deletedAt),
          ),
        )
        .orderBy(desc(organizationMembers.joinedAt), desc(organizationMembers.id))
        .limit(1);

      if (membership)
        await transaction
          .select({ id: organizations.id })
          .from(organizations)
          .where(eq(organizations.id, membership.organizationId))
          .for('update');
      const existingProjects = membership
        ? await transaction
            .select({ id: projects.id })
            .from(projects)
            .where(and(eq(projects.organizationId, membership.organizationId), isNull(projects.deletedAt)))
            .limit(1)
        : [];
      const decision = decide({
        registeredAccount: this.accounts.isRegistered(user),
        hasOrganization: Boolean(membership),
        hasProject: existingProjects.length > 0,
      });
      let organizationId = membership?.organizationId;
      if (decision.createOrganization) {
        const [organization] = await transaction
          .insert(organizations)
          .values({
            name: defaults.organizationName,
            defaultPartySettings: defaults.partySettings,
          })
          .returning({ id: organizations.id });
        organizationId = organization.id;
        await transaction.insert(organizationMembers).values({ organizationId, userId, role: decision.role });
      }
      if (!organizationId) throw new OperationalError('WORKSPACE_ORGANIZATION_NOT_PERSISTED');
      if (decision.createProject)
        await transaction.insert(projects).values({
          organizationId,
          name: defaults.projectName,
          defaultPartySettings: defaults.partySettings,
        });
    });
  }
}
