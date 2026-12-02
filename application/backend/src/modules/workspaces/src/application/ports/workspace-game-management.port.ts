import type { ProjectId } from '@pleey/domain/project';

export abstract class WorkspaceGameManagementPort {
  abstract countProjectGames(projectId: ProjectId): Promise<number>;

  abstract reassignProjectGames(sourceProjectId: ProjectId, targetProjectId: ProjectId): Promise<void>;
}
