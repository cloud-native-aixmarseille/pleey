import type { UserId } from '@pleey/domain/identity';
import type { ProjectId } from '@pleey/domain/project';
import type { OrganizationMember } from '../../domain/organizations/entities/organization-member.js';
import type { Project } from '../../domain/projects/entities/project.js';

export interface ProjectRemovalFacts {
  readonly project: Project | null;
  readonly membership: OrganizationMember | null;
  readonly projectCount: number;
  readonly gameCount: number;
  readonly target: Project | null;
}

export abstract class WorkspaceGameManagementPort {
  /** One atomic operation; validation receives the locked facts that will be committed. */
  abstract removeProject(
    projectId: ProjectId,
    actorId: UserId,
    targetId: ProjectId | undefined,
    decide: (facts: ProjectRemovalFacts) => { readonly moveGamesTo: ProjectId } | null,
  ): Promise<void>;
}
