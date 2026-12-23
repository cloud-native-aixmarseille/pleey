import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { OrganizationRole } from '@pleey/domain/organization';
import { describe, expect, it } from 'vitest';
import { ThemePermissionFixtureFactory } from '../../test-utils/fixtures/theme-permission-fixture-factory.js';
import { GetThemeAccessUseCase } from './get-theme-access-use-case.js';

describe('GetThemeAccessUseCase', () => {
  it.each([OrganizationRole.OWNER, OrganizationRole.MANAGER, OrganizationRole.MEMBER])(
    'projects decisions with reasons for %s',
    async (role) => {
      // Arrange
      const { permissions } = new ThemePermissionFixtureFactory().create(role);
      const useCase = new GetThemeAccessUseCase(permissions);
      // Act
      const result = await useCase.execute(backendTestIdentifiers.organization(1), backendTestIdentifiers.user(1));
      // Assert
      const decision =
        role === OrganizationRole.MEMBER
          ? { allowed: false, reason: 'INSUFFICIENT_PERMISSIONS' }
          : { allowed: true, reason: null };
      expect(result).toEqual({
        read: { allowed: true, reason: null },
        create: decision,
        update: decision,
        uploadAsset: decision,
      });
    },
  );

  it('conceals organizations outside the user membership', async () => {
    // Arrange
    const { permissions } = new ThemePermissionFixtureFactory().create(null);
    const useCase = new GetThemeAccessUseCase(permissions);
    // Act + Assert
    await expect(
      useCase.execute(backendTestIdentifiers.organization(1), backendTestIdentifiers.user(1)),
    ).rejects.toThrow('ORGANIZATION_NOT_FOUND');
  });
});
