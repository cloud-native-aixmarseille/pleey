import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { OrganizationRole } from '@pleey/domain/organization';
import { vi } from 'vitest';
import type {
  ProjectRemovalFacts,
  WorkspaceGameManagementPort,
} from '../../../application/ports/workspace-game-management.port.js';
import { DeleteProjectUseCase } from '../../../application/projects/use-cases/delete-project-use-case.js';
import { Project } from '../../../domain/projects/entities/project.js';
import { createOrganizationMemberRepositoryMock } from '../../mock-factories/organization.mock-factory.js';
import { createWorkspacePermissionServices } from '../workspace-permission-fixture-factory.js';
import { createOrganizationMemberFixture } from './organization-member.fixture.js';

export class ProjectRemovalFixture {
  readonly actorId = backendTestIdentifiers.user(22);
  readonly projectId = backendTestIdentifiers.project(8);
  readonly targetId = backendTestIdentifiers.project(9);
  readonly organizationId = backendTestIdentifiers.organization(3);
  readonly facts: ProjectRemovalFacts;
  readonly removeProject = vi.fn(
    async (
      _id: string,
      _actor: string,
      _target: string | undefined,
      validate: Parameters<WorkspaceGameManagementPort['removeProject']>[3],
    ) => {
      validate(this.facts);
    },
  );
  readonly useCase: DeleteProjectUseCase;

  constructor(overrides: Partial<ProjectRemovalFacts> = {}) {
    this.facts = {
      project: new Project(this.projectId, 'Source', null, this.organizationId, new Date()),
      target: new Project(this.targetId, 'Target', null, this.organizationId, new Date()),
      membership: createOrganizationMemberFixture({
        organizationId: this.organizationId,
        userId: this.actorId,
        role: OrganizationRole.OWNER,
      }),
      projectCount: 2,
      gameCount: 1,
      ...overrides,
    };
    this.useCase = new DeleteProjectUseCase(
      createWorkspacePermissionServices(createOrganizationMemberRepositoryMock()).projectPermissions,
      { removeProject: this.removeProject },
    );
  }
}
