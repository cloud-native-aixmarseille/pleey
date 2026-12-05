import { Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { games, organizations, projects } from '@pleey/backend-database/schema';
import type { UserId } from '@pleey/domain/identity';
import type { ProjectId } from '@pleey/domain/project';
import { and, count, eq, isNull } from 'drizzle-orm';
import { WorkspaceGameManagementPort } from '../application/ports/workspace-game-management.port.js';
import { OrganizationIdentifier } from '../application/shared/services/identifiers/organization-identifier.js';
import { ProjectMigrationTargetRequiredError, ProjectNotFoundError } from '../domain/projects/errors/index.js';
import { DrizzleOrganizationMemberRepository } from './organizations/repositories/drizzle-organization-member-repository.js';
import { DrizzleProjectRepository } from './projects/repositories/drizzle-project-repository.js';

@Injectable()
export class DrizzleWorkspaceGameManagementAdapter extends WorkspaceGameManagementPort {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    private readonly organizationIdentifier: OrganizationIdentifier,
    private readonly projects: DrizzleProjectRepository,
    private readonly members: DrizzleOrganizationMemberRepository,
  ) {
    super();
  }

  async removeProject(
    projectId: ProjectId,
    actorId: UserId,
    targetId: ProjectId | undefined,
    validate: Parameters<WorkspaceGameManagementPort['removeProject']>[3],
  ): Promise<void> {
    await this.database.transaction(async (transaction) => {
      const [source] = await transaction
        .select({ organizationId: projects.organizationId })
        .from(projects)
        .where(eq(projects.id, projectId));
      if (!source) throw new ProjectNotFoundError({ operation: 'drizzle-workspace-game-management.adapter' });
      // The organization serializes project removal, game creation/relocation and membership changes.
      await transaction
        .select({ id: organizations.id })
        .from(organizations)
        .where(eq(organizations.id, source.organizationId))
        .for('update');
      const project = await this.projects.findById(projectId, transaction);
      const organizationId = this.organizationIdentifier.parse(source.organizationId);
      const membership = await this.members.findByOrganizationAndUser(organizationId, actorId, transaction);
      const [gameCount] = await transaction
        .select({ count: count() })
        .from(games)
        .where(and(eq(games.projectId, projectId), isNull(games.deletedAt)));
      validate({
        project,
        membership,
        projectCount: await this.projects.countByOrganization(organizationId, transaction),
        gameCount: gameCount.count,
        target: targetId ? await this.projects.findById(targetId, transaction) : null,
      });
      if (gameCount.count > 0) {
        if (!targetId)
          throw new ProjectMigrationTargetRequiredError({ operation: 'drizzle-workspace-game-management.adapter' });
        await transaction
          .update(games)
          .set({ projectId: targetId })
          .where(and(eq(games.projectId, projectId), isNull(games.deletedAt)));
      }
      await transaction.update(projects).set({ deletedAt: new Date() }).where(eq(projects.id, projectId));
    });
  }
}
