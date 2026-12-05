import { createStartupCapabilitiesFixture } from '@pleey/backend-capabilities/testing';
import { Capability } from '@pleey/domain/capabilities';
import { describe, expect, it } from 'vitest';
import { ThemeErrorCode } from '../../domain/errors/theme-error.js';
import { ThemeRepositoryMockFactory } from '../../test-utils/mock-factories/theme-repository-mock-factory.js';
import { ThemeAssetIdentifier } from '../services/theme-asset-identifier.js';
import { GetThemeAssetUseCase } from './get-theme-asset-use-case.js';

const assetId = new ThemeAssetIdentifier().parse('01900000-0000-7000-8000-000000000001');

describe('GetThemeAssetUseCase', () => {
  it('returns hosted image content for party participants without workspace membership', async () => {
    // Arrange
    const repository = new ThemeRepositoryMockFactory().create();
    const asset = { content: new Uint8Array([1, 2, 3]), mimeType: 'image/webp' };
    repository.findAsset.mockResolvedValue(asset);
    const useCase = new GetThemeAssetUseCase(
      repository,
      createStartupCapabilitiesFixture({ [Capability.MEDIA]: true, [Capability.IMPORTS]: true }),
    );
    // Act
    const result = await useCase.execute(assetId);
    // Assert
    expect(result).toEqual(asset);
    expect(repository.findAsset).toHaveBeenCalledWith(assetId);
  });

  it('rejects an unknown asset', async () => {
    // Arrange
    const repository = new ThemeRepositoryMockFactory().create();
    const useCase = new GetThemeAssetUseCase(
      repository,
      createStartupCapabilitiesFixture({ [Capability.MEDIA]: true, [Capability.IMPORTS]: true }),
    );
    // Act + Assert
    await expect(useCase.execute(assetId)).rejects.toThrow(ThemeErrorCode.NOT_FOUND);
  });
});
