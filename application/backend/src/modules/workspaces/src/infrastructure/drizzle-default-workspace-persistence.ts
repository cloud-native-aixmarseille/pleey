import { Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { organizationMembers, organizations, projects, users } from '@pleey/backend-database/schema';
import type { UserId } from '@pleey/domain/identity';
import { OrganizationRole } from '@pleey/domain/organization';
import { and, desc, eq, isNull } from 'drizzle-orm';
import type { DefaultWorkspacePersistence } from '../application/ports/default-workspace-persistence.js';
import { InsufficientPermissionsError } from '../domain/organizations/errors/insufficient-permissions.error.js';

@Injectable()
export class DrizzleDefaultWorkspacePersistence implements DefaultWorkspacePersistence {
  constructor(@InjectDrizzle() private readonly database: Database) {}

  async ensure(userId: UserId, defaults: Parameters<DefaultWorkspacePersistence['ensure']>[1]): Promise<void> {
    await this.database.transaction(async (transaction) => {
      const [user] = await transaction.select().from(users).where(eq(users.id, userId)).for('update');
      if (!user || user.deletedAt || user.isAnonymous || user.banned)
        throw new InsufficientPermissionsError({ operation: 'provisionDefaultWorkspace' });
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

      let organizationId = membership?.organizationId;
      if (!organizationId) {
        const [organization] = await transaction
          .insert(organizations)
          .values({
            name: defaults.organizationName,
            defaultPartySettings: defaults.partySettings,
          })
          .returning({ id: organizations.id });
        organizationId = organization.id;
        await transaction.insert(organizationMembers).values({ organizationId, userId, role: OrganizationRole.OWNER });
      } else {
        await transaction
          .select({ id: organizations.id })
          .from(organizations)
          .where(eq(organizations.id, organizationId))
          .for('update');
      }

      const [project] = await transaction
        .select({ id: projects.id })
        .from(projects)
        .where(and(eq(projects.organizationId, organizationId), isNull(projects.deletedAt)))
        .limit(1);
      if (!project)
        await transaction.insert(projects).values({
          organizationId,
          name: defaults.projectName,
          defaultPartySettings: defaults.partySettings,
        });
    });
  }
}
