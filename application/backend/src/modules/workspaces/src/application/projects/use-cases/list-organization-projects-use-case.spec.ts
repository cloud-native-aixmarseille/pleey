import { PaginationQueryNormalizer } from '@pleey/backend-primitives/pagination';
import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { describe, expect, it } from 'vitest';
import { OrganizationErrorCode } from '../../../domain/organizations/enums/organization-error-code.enum.js';
import { createWorkspacePermissionServices } from '../../../test-utils/fixtures/workspace-permission-fixture-factory.js';
import {
  createOrganizationMemberRepositoryMock,
  createOrganizationRepositoryMock,
} from '../../../test-utils/mock-factories/organization.mock-factory.js';
import { createProjectRepositoryMock } from '../../../test-utils/mock-factories/project-repository.mock-factory.js';
import { ListOrganizationProjectsUseCase } from './list-organization-projects-use-case.js';

const paginationQueryNormalizer = new PaginationQueryNormalizer();

describe('ListOrganizationProjectsUseCase', () => {
  it('forwards trimmed search terms to the project repository', async () => {
    // Arrange
    const organizationId = backendTestIdentifiers.organization(8);
    const organizationRepository = createOrganizationRepositoryMock({
      findById: { id: organizationId } as never,
    });
    const memberRepository = createOrganizationMemberRepositoryMock({
      findByOrganizationAndUser: { organizationId } as never,
    });
    const projectRepository = createProjectRepositoryMock({
      findPageByOrganization: {
        items: [],
        totalCount: 0,
        overallCount: 0,
        page: 1,
        pageSize: 9,
        totalPages: 1,
      } as never,
    });

    const useCase = new ListOrganizationProjectsUseCase(
      createWorkspacePermissionServices(memberRepository as never, organizationRepository as never).membershipAccess,
      createWorkspacePermissionServices(memberRepository as never, organizationRepository as never).projectPermissions,
      projectRepository as never,
      organizationRepository as never,
      paginationQueryNormalizer,
    );

    // Act
    await useCase.execute(
      {
        organizationId,
        search: '  launch  ',
      },
      backendTestIdentifiers.user(2),
    );

    // Assert
    expect(projectRepository.findPageByOrganization).toHaveBeenCalledWith(organizationId, 1, 9, 'launch');
  });

  it('rejects non-members before querying projects', async () => {
    // Arrange
    const organizationId = backendTestIdentifiers.organization(9);
    const organizationRepository = createOrganizationRepositoryMock({
      findById: { id: organizationId } as never,
    });
    const memberRepository = createOrganizationMemberRepositoryMock({
      findByOrganizationAndUser: null,
    });
    const projectRepository = createProjectRepositoryMock();

    const useCase = new ListOrganizationProjectsUseCase(
      createWorkspacePermissionServices(memberRepository as never, organizationRepository as never).membershipAccess,
      createWorkspacePermissionServices(memberRepository as never, organizationRepository as never).projectPermissions,
      projectRepository as never,
      organizationRepository as never,
      paginationQueryNormalizer,
    );

    // Act + Assert
    await expect(useCase.execute({ organizationId }, backendTestIdentifiers.user(4))).rejects.toThrow(
      OrganizationErrorCode.ORGANIZATION_NOT_FOUND,
    );
    expect(projectRepository.findPageByOrganization).not.toHaveBeenCalled();
  });
});
