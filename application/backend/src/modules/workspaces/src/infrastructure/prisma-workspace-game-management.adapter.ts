import { Injectable } from '@nestjs/common';
import { PrismaService } from '@pleey/backend-database/runtime';
import { WorkspaceGameManagementPort } from '../application/ports/workspace-game-management.port.js';
import type { ProjectId } from '../domain/projects/entities/project.js';

@Injectable()
export class PrismaWorkspaceGameManagementAdapter extends WorkspaceGameManagementPort {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async countProjectGames(projectId: ProjectId): Promise<number> {
    return this.prisma.game.count({
      where: {
        projectId,
        deletedAt: null,
      },
    });
  }

  async reassignProjectGames(sourceProjectId: ProjectId, targetProjectId: ProjectId): Promise<void> {
    await this.prisma.game.updateMany({
      where: {
        projectId: sourceProjectId,
        deletedAt: null,
      },
      data: {
        projectId: targetProjectId,
      },
    });
  }
}
