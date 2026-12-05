import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { OrganizationRole } from '@pleey/domain/organization';
import { describe, expect, it } from 'vitest';
import { OrganizationErrorCode } from '../../../domain/organizations/enums/organization-error-code.enum.js';
import { Project } from '../../../domain/projects/entities/project.js';
import { ProjectErrorCode } from '../../../domain/projects/enums/project-error-code.enum.js';
import { createOrganizationMemberFixture } from '../../../test-utils/fixtures/unit/organization-member.fixture.js';
import { ProjectRemovalFixture } from '../../../test-utils/fixtures/unit/project-removal.fixture.js';

describe('DeleteProjectUseCase', () => {
  it.each([{ project: null }, { membership: null }])('hides an absent or inaccessible project', async (facts) => {
    // Arrange
    const fixture = new ProjectRemovalFixture(facts);
    // Act + Assert
    await expect(fixture.useCase.execute(fixture.projectId, fixture.actorId, fixture.targetId)).rejects.toThrow(
      ProjectErrorCode.PROJECT_NOT_FOUND,
    );
  });

  it('refuses deletion of the last project from the facts locked for the write', async () => {
    // Arrange
    const fixture = new ProjectRemovalFixture({ projectCount: 1 });
    // Act + Assert
    await expect(fixture.useCase.execute(fixture.projectId, fixture.actorId)).rejects.toThrow(
      ProjectErrorCode.CANNOT_DELETE_LAST_PROJECT,
    );
  });

  it('requires a target when the project contains games', async () => {
    // Arrange
    const fixture = new ProjectRemovalFixture();
    // Act + Assert
    await expect(fixture.useCase.execute(fixture.projectId, fixture.actorId)).rejects.toThrow(
      ProjectErrorCode.PROJECT_MIGRATION_TARGET_REQUIRED,
    );
  });

  it('refuses removal by a member without management authority', async () => {
    // Arrange
    const fixture = new ProjectRemovalFixture({
      membership: createOrganizationMemberFixture({ role: OrganizationRole.MEMBER }),
    });
    // Act + Assert
    await expect(fixture.useCase.execute(fixture.projectId, fixture.actorId, fixture.targetId)).rejects.toThrow(
      OrganizationErrorCode.INSUFFICIENT_PERMISSIONS,
    );
  });

  it('refuses relocation outside the source organization', async () => {
    // Arrange
    const fixture = new ProjectRemovalFixture({
      target: new Project(
        backendTestIdentifiers.project(9),
        'Foreign target',
        null,
        backendTestIdentifiers.organization(99),
        new Date(),
      ),
    });
    // Act + Assert
    await expect(fixture.useCase.execute(fixture.projectId, fixture.actorId, fixture.targetId)).rejects.toThrow(
      ProjectErrorCode.PROJECT_MIGRATION_TARGET_NOT_FOUND,
    );
  });

  it('rejects relocation back to the removed project', async () => {
    // Arrange
    const fixture = new ProjectRemovalFixture();
    // Act + Assert
    await expect(fixture.useCase.execute(fixture.projectId, fixture.actorId, fixture.projectId)).rejects.toThrow(
      ProjectErrorCode.PROJECT_MIGRATION_TARGET_INVALID,
    );
  });

  it('rejects an absent relocation target', async () => {
    // Arrange
    const fixture = new ProjectRemovalFixture({ target: null });
    // Act + Assert
    await expect(fixture.useCase.execute(fixture.projectId, fixture.actorId, fixture.targetId)).rejects.toThrow(
      ProjectErrorCode.PROJECT_MIGRATION_TARGET_NOT_FOUND,
    );
  });

  it('accepts relocation and removal as one persistence operation', async () => {
    // Arrange
    const fixture = new ProjectRemovalFixture();
    // Act
    await fixture.useCase.execute(fixture.projectId, fixture.actorId, fixture.targetId);
    // Assert
    expect(fixture.removeProject).toHaveBeenCalledOnce();
  });

  it('allows an empty project to be removed without a target', async () => {
    // Arrange
    const fixture = new ProjectRemovalFixture({ gameCount: 0 });
    // Act
    await fixture.useCase.execute(fixture.projectId, fixture.actorId);
    // Assert
    expect(fixture.removeProject).toHaveBeenCalledOnce();
  });
});
