import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { OrganizationRole } from '@pleey/domain/organization';
import { OrganizationErrorCode } from '../../../domain/organizations/enums/organization-error-code.enum.js';
import { createOrganizationMemberFixture } from '../../../test-utils/fixtures/unit/organization-member.fixture.js';
import { createWorkspacePermissionServices } from '../../../test-utils/fixtures/workspace-permission-fixture-factory.js';
import {
  createOrganizationMemberRepositoryMock,
  createOrganizationRepositoryMock,
} from '../../../test-utils/mock-factories/organization.mock-factory.js';
import { createProjectRepositoryMock } from '../../../test-utils/mock-factories/project-repository.mock-factory.js';
import type { CreateOrganizationDto } from '../dto/create-organization-dto.js';
import { CreateOrganizationUseCase } from './create-organization-use-case.js';

describe('CreateOrganizationUseCase', () => {
  it('throws when organization name already exists', async () => {
    // Arrange
    const organizationRepository = createOrganizationRepositoryMock({
      findByName: { id: 1 } as never,
    });
    const memberRepository = createOrganizationMemberRepositoryMock();
    const projectRepository = createProjectRepositoryMock();
    const useCase = new CreateOrganizationUseCase(
      createWorkspacePermissionServices(memberRepository as never, organizationRepository as never).membershipAccess,
      organizationRepository as never,
      memberRepository as never,
      projectRepository as never,
    );

    // Act + Assert
    await expect(
      useCase.execute({ name: 'Org', description: '' } satisfies CreateOrganizationDto, backendTestIdentifiers.user(1)),
    ).rejects.toThrow(OrganizationErrorCode.ORGANIZATION_NAME_ALREADY_EXISTS);
  });

  it('creates organization and assigns owner role', async () => {
    // Arrange
    const organizationRepository = createOrganizationRepositoryMock({
      findByName: null,
      create: { id: 10, name: 'Org', description: null } as never,
    });
    const memberRepository = createOrganizationMemberRepositoryMock({
      create: createOrganizationMemberFixture({ role: OrganizationRole.OWNER }),
    });
    const projectRepository = createProjectRepositoryMock({ create: undefined });
    const useCase = new CreateOrganizationUseCase(
      createWorkspacePermissionServices(memberRepository as never, organizationRepository as never).membershipAccess,
      organizationRepository as never,
      memberRepository as never,
      projectRepository as never,
    );

    const dto: CreateOrganizationDto = { name: 'Org' };
    // Act
    const org = await useCase.execute(dto, backendTestIdentifiers.user(1));
    // Assert
    expect(memberRepository.create).toHaveBeenCalledWith(10, backendTestIdentifiers.user(1), OrganizationRole.OWNER);
    expect(projectRepository.create).toHaveBeenCalledWith(10, 'Default', null, {
      defaultPartySettings: null,
    });
    expect(org).toMatchObject({ id: 10, name: 'Org' });
  });
});
