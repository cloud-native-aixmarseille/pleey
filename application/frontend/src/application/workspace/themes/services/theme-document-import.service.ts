import type { ThemeDocument } from '@pleey/domain/theme';
import { inject, injectable } from 'inversify';
import { ThemeError, ThemeErrorCode } from '../../../../domains/theme/errors/theme-error';
import { ThemeDocumentNormalizer } from '../../../../domains/theme/services/theme-document-normalizer';
import {
  type ThemeAssetUriReaderPort,
  ThemeAssetUriReaderPortToken,
  type ThemeDocumentFileReaderPort,
  ThemeDocumentFileReaderPortToken,
} from '../ports/theme-document-transfer.port';

type ImportedAssetKey = 'logoAssetUri' | 'backgroundAssetUri';
type StoredAssetKey = 'logoAssetId' | 'backgroundAssetId';
interface PreparedThemeImport {
  readonly document: ThemeDocument;
  readonly assets: readonly { readonly kind: StoredAssetKey; readonly file: File }[];
}

const ASSET_KEYS = [
  ['logoAssetUri', 'logoAssetId'],
  ['backgroundAssetUri', 'backgroundAssetId'],
] as const satisfies readonly (readonly [ImportedAssetKey, StoredAssetKey])[];

@injectable()
export class ThemeDocumentImportService {
  constructor(
    @inject(ThemeDocumentNormalizer) private readonly normalizer: ThemeDocumentNormalizer,
    @inject(ThemeDocumentFileReaderPortToken) private readonly files: ThemeDocumentFileReaderPort,
    @inject(ThemeAssetUriReaderPortToken) private readonly assets: ThemeAssetUriReaderPort,
  ) {}

  async execute(file: File, options: { readonly allowAssetUpload: boolean }): Promise<PreparedThemeImport> {
    const source = this.record(await this.files.readDocument(file), 'document');
    const importedOverrides = this.record(source.overrides ?? {}, 'overrides');
    const importedAssets = this.record(importedOverrides.assets ?? {}, 'assets');
    const assets = await this.importAssets(importedAssets, options.allowAssetUpload);
    return {
      assets: assets.files,
      document: this.normalizer.normalize({
        ...source,
        overrides: {
          ...importedOverrides,
          assets: Object.keys(assets.values).length > 0 ? { ...importedAssets, ...assets.values } : undefined,
        },
      }),
    };
  }

  private async importAssets(
    source: Record<string, unknown>,
    allowAssetUpload: boolean,
  ): Promise<{ values: Record<string, string | null>; files: { kind: StoredAssetKey; file: File }[] }> {
    const result: Record<string, string | null> = {};
    const files: { kind: StoredAssetKey; file: File }[] = [];
    for (const [uriKey, idKey] of ASSET_KEYS) {
      const uri = source[uriKey];
      delete source[uriKey];
      if (uri === null) result[idKey] = null;
      else if (typeof uri === 'string' && uri.trim()) {
        if (!allowAssetUpload) {
          throw new ThemeError(ThemeErrorCode.INVALID_ASSET, { field: uriKey, reason: 'permissionDenied' });
        }
        files.push({ kind: idKey, file: await this.assets.readAsset(uri) });
        result[idKey] = null;
      } else if (uri !== undefined) {
        throw new ThemeError(ThemeErrorCode.INVALID_ASSET, { field: uriKey });
      }
    }
    return { values: result, files };
  }

  private record(value: unknown, field: string): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new ThemeError(ThemeErrorCode.INVALID_DOCUMENT, { field });
    }
    return { ...(value as Record<string, unknown>) };
  }
}
