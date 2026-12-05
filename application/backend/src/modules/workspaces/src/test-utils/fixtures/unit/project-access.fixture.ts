import { ProjectAccessService } from '../../../application/projects/services/project-access-service.js';
import type { OrganizationMember } from '../../../domain/organizations/entities/organization-member.js';
import type { Project } from '../../../domain/projects/entities/project.js';
import { createOrganizationMemberRepositoryMock } from '../../mock-factories/organization.mock-factory.js';
import { createProjectRepositoryMock } from '../../mock-factories/project-repository.mock-factory.js';
import { createWorkspacePermissionServices } from '../workspace-permission-fixture-factory.js';
import { createOrganizationMemberFixture } from './organization-member.fixture.js';
import { createProjectFixture } from './project.fixture.js';

interface ProjectAccessFixtureOptions {
  readonly project?: Project | null;
  readonly member?: OrganizationMember | null;
}

export function createProjectAccessFixture({
  project = createProjectFixture(),
  member = createOrganizationMemberFixture({ organizationId: project?.organizationId }),
}: ProjectAccessFixtureOptions = {}) {
  const projectRepository = createProjectRepositoryMock({ findById: project });
  const memberRepository = createOrganizationMemberRepositoryMock({ findByOrganizationAndUser: member });
  const { membershipAccess } = createWorkspacePermissionServices(memberRepository);
  return {
    service: new ProjectAccessService(projectRepository, membershipAccess),
    projectRepository,
    memberRepository,
  };
}
