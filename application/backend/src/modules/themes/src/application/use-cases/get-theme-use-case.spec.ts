import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { OrganizationRole } from '@pleey/domain/organization';
import { describe, expect, it } from 'vitest';
import { ThemeErrorCode } from '../../domain/errors/theme-error.js';
import { ThemeFixtureFactory } from '../../test-utils/fixtures/theme-fixture-factory.js';
import { ThemePermissionFixtureFactory } from '../../test-utils/fixtures/theme-permission-fixture-factory.js';
import { ThemeRepositoryMockFactory } from '../../test-utils/mock-factories/theme-repository-mock-factory.js';
import { GetThemeUseCase } from './get-theme-use-case.js';

describe('GetThemeUseCase', () => {
  it('loads a theme by id within the authorized organization', async () => {
    // Arrange
    const theme = new ThemeFixtureFactory().createManagedTheme();
    const repository = new ThemeRepositoryMockFactory().create();
    const membership = new ThemePermissionFixtureFactory().create();
    repository.findById.mockResolvedValue(theme);
    const useCase = new GetThemeUseCase(repository, membership.permissions);
    // Act
    const result = await useCase.execute(theme.organizationId, backendTestIdentifiers.user(1), theme.id);
    // Assert
    expect(result).toEqual(theme);
    expect(repository.findById).toHaveBeenCalledWith(theme.organizationId, theme.id);
  });

  it.each([
    { role: null, error: 'ORGANIZATION_NOT_FOUND' },
    { role: OrganizationRole.MEMBER, error: 'INSUFFICIENT_PERMISSIONS' },
  ])('rejects unauthorized theme editing: $error', async ({ role, error }) => {
    // Arrange
    const theme = new ThemeFixtureFactory().createManagedTheme();
    const repository = new ThemeRepositoryMockFactory().create();
    const membership = new ThemePermissionFixtureFactory().create(role);
    const useCase = new GetThemeUseCase(repository, membership.permissions);
    // Act + Assert
    await expect(useCase.execute(theme.organizationId, backendTestIdentifiers.user(1), theme.id)).rejects.toThrow(
      error,
    );
    expect(repository.findById).not.toHaveBeenCalled();
  });

  it('reports missing or foreign-organization themes as not found', async () => {
    // Arrange
    const theme = new ThemeFixtureFactory().createManagedTheme();
    const repository = new ThemeRepositoryMockFactory().create();
    const membership = new ThemePermissionFixtureFactory().create();
    const useCase = new GetThemeUseCase(repository, membership.permissions);
    // Act + Assert
    await expect(useCase.execute(theme.organizationId, backendTestIdentifiers.user(1), theme.id)).rejects.toThrow(
      ThemeErrorCode.NOT_FOUND,
    );
  });
});
