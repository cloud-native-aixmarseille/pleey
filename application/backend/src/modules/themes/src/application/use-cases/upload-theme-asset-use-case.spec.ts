import { createStartupCapabilitiesFixture } from '@pleey/backend-capabilities/testing';
import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { Capability } from '@pleey/domain/capabilities';
import { OrganizationRole } from '@pleey/domain/organization';
import { describe, expect, it, vi } from 'vitest';
import { ThemePermissionFixtureFactory } from '../../test-utils/fixtures/theme-permission-fixture-factory.js';

import { ThemeRepositoryMockFactory } from '../../test-utils/mock-factories/theme-repository-mock-factory.js';
import { GetThemeAccessUseCase } from './get-theme-access-use-case.js';
import { UploadThemeAssetUseCase } from './upload-theme-asset-use-case.js';

describe('UploadThemeAssetUseCase', () => {
  it('authorizes before reading or decoding an upload', async () => {
    // Arrange
    const repository = new ThemeRepositoryMockFactory().create();
    const membership = new ThemePermissionFixtureFactory().create(OrganizationRole.MEMBER);
    const permissions = membership.permissions;
    const processor = { process: vi.fn() };
    const source = { read: vi.fn() };
    const service = new UploadThemeAssetUseCase(
      repository,
      permissions,
      processor,
      createStartupCapabilitiesFixture({ [Capability.MEDIA]: true, [Capability.IMPORTS]: true }),
    );
    // Act + Assert
    await expect(
      service.execute(backendTestIdentifiers.organization(1), backendTestIdentifiers.user(1), source),
    ).rejects.toThrow('INSUFFICIENT_PERMISSIONS');
    expect(source.read).not.toHaveBeenCalled();
    expect(processor.process).not.toHaveBeenCalled();
    expect(repository.createAsset).not.toHaveBeenCalled();
  });
  it('rechecks membership after a previous allowed projection', async () => {
    // Arrange
    const repository = new ThemeRepositoryMockFactory().create();
    const { permissions, workspaceAccess } = new ThemePermissionFixtureFactory().create();
    const source = { read: vi.fn() };
    const processor = { process: vi.fn() };
    const organizationId = backendTestIdentifiers.organization(1);
    const userId = backendTestIdentifiers.user(1);
    await new GetThemeAccessUseCase(permissions).execute(organizationId, userId);
    workspaceAccess.resolveManagement.mockResolvedValue({ allowed: false, reason: 'INSUFFICIENT_PERMISSIONS' });
    const service = new UploadThemeAssetUseCase(
      repository,
      permissions,
      processor,
      createStartupCapabilitiesFixture({ [Capability.MEDIA]: true, [Capability.IMPORTS]: true }),
    );
    // Act + Assert
    await expect(service.execute(organizationId, userId, source)).rejects.toThrow('INSUFFICIENT_PERMISSIONS');
    expect(source.read).not.toHaveBeenCalled();
    expect(repository.createAsset).not.toHaveBeenCalled();
  });
});
