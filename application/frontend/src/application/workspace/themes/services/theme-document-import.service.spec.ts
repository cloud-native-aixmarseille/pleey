import { describe, expect, it, vi } from 'vitest';
import { ThemeDocumentNormalizer } from '../../../../domains/theme/services/theme-document-normalizer';
import type { ThemeAssetUriReaderPort, ThemeDocumentFileReaderPort } from '../ports/theme-document-transfer.port';
import { ThemeDocumentImportService } from './theme-document-import.service';

describe('ThemeDocumentImportService', () => {
  it('prepares imported asset bytes without publishing them or persisting external URLs', async () => {
    // Arrange
    const asset = new File(['image'], 'logo.png', { type: 'image/png' });
    const files: ThemeDocumentFileReaderPort = {
      readDocument: vi.fn().mockResolvedValue({
        schemaVersion: 1,
        baseThemeId: 'cyber-arcade',
        name: 'Imported theme',
        overrides: {
          assets: { logoAssetUri: 'https://example.com/logo.png', backgroundAssetUri: null },
        },
      }),
    };
    const assets: ThemeAssetUriReaderPort = { readAsset: vi.fn().mockResolvedValue(asset) };
    const service = new ThemeDocumentImportService(new ThemeDocumentNormalizer(), files, assets);
    // Act
    const document = await service.execute(new File([], 'theme.json'), {
      allowAssetUpload: true,
    });
    // Assert
    expect(assets.readAsset).toHaveBeenCalledWith('https://example.com/logo.png');
    expect(document.assets).toEqual([{ kind: 'logoAssetId', file: asset }]);
    expect(document.document.overrides.assets).toEqual({
      logoAssetId: null,
      backgroundAssetId: null,
    });
  });

  it('rejects asset URIs when upload permission is not allowed', async () => {
    // Arrange
    const files: ThemeDocumentFileReaderPort = {
      readDocument: vi.fn().mockResolvedValue({
        schemaVersion: 1,
        baseThemeId: 'cyber-arcade',
        name: 'Imported theme',
        overrides: { assets: { logoAssetUri: 'https://example.com/logo.png' } },
      }),
    };
    const assets: ThemeAssetUriReaderPort = { readAsset: vi.fn() };
    const service = new ThemeDocumentImportService(new ThemeDocumentNormalizer(), files, assets);
    // Act + Assert
    await expect(service.execute(new File([], 'theme.json'), { allowAssetUpload: false })).rejects.toThrow(
      'Invalid theme image.',
    );
    expect(assets.readAsset).not.toHaveBeenCalled();
  });
});
