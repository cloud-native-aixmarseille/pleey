import { type Mocked, vi } from 'vitest';
import type { PlayableContentImportSource } from '../../application/types/shared/services/playable-content-import/import-source.js';

export function createPlayableContentImportSourceMock(
  fileName: string,
  content = 'unused',
): Mocked<PlayableContentImportSource> {
  return {
    fileName,
    readAll: vi.fn<PlayableContentImportSource['readAll']>().mockResolvedValue(content),
    readLines: vi.fn<PlayableContentImportSource['readLines']>().mockImplementation(async function* () {
      yield* content.split(/\r?\n/u);
    }),
  };
}
