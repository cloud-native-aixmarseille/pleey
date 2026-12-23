import { PlayableImportItemKind } from './import-parser.types.js';

export abstract class AbstractPlayableContentImportFormatParser {
  protected resolveSupportFromFileName(fileName: string, supportedFileExtensions: readonly string[]): boolean | null {
    const normalizedFileName = fileName.toLowerCase();

    if (supportedFileExtensions.some((extension) => normalizedFileName.endsWith(extension))) {
      return true;
    }

    if (normalizedFileName.includes('.')) {
      return false;
    }

    return null;
  }

  protected normalizeKind(value: string | undefined): PlayableImportItemKind | undefined {
    if (!value) {
      return undefined;
    }

    const normalized = value.toLowerCase().replace(/[^a-z]/gu, '');

    if (normalized === 'truefalse' || normalized === 'boolean') {
      return PlayableImportItemKind.TRUE_FALSE;
    }

    return PlayableImportItemKind.MULTIPLE;
  }

  protected parseTextNumber(value: string | undefined): number | null | undefined {
    if (value === undefined) return undefined;
    const normalized = value.trim();
    if (normalized === 'null') return null;
    return /^-?\d+$/u.test(normalized) ? Number(normalized) : Number.NaN;
  }
}
