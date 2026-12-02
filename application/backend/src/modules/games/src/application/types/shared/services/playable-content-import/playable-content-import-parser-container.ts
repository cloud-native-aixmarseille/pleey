import { Injectable } from '@nestjs/common';
import { PlayableContentImportUnsupportedFormatError } from '../../../../../domain/types/shared/errors/playable-content-import-unsupported-format.error.js';
import { CsvPlayableContentImportFormatParser } from './csv-playable-content-import-format-parser.js';
import type { PlayableContentImportFormatParser } from './import-format-parser.js';
import type { RawImportItem } from './import-parser.types.js';
import { PlayableContentImportSource } from './import-source.js';
import { JsonPlayableContentImportFormatParser } from './json-playable-content-import-format-parser.js';
import { MarkdownPlayableContentImportFormatParser } from './markdown-playable-content-import-format-parser.js';
import { PlaintextPlayableContentImportFormatParser } from './plaintext-playable-content-import-format-parser.js';

function createBufferedPlayableContentImportSource(fileName: string, content: string): PlayableContentImportSource {
  return {
    fileName,
    async readAll(): Promise<string> {
      return content;
    },
    async *readLines(): AsyncIterable<string> {
      for (const line of content.split(/\r?\n/u)) {
        yield line;
      }
    },
  };
}

@Injectable()
export class PlayableContentImportParserContainer {
  private readonly parsers: readonly PlayableContentImportFormatParser[];

  constructor(
    csvParser: CsvPlayableContentImportFormatParser,
    jsonParser: JsonPlayableContentImportFormatParser,
    markdownParser: MarkdownPlayableContentImportFormatParser,
    plaintextParser: PlaintextPlayableContentImportFormatParser,
  ) {
    this.parsers = [csvParser, jsonParser, markdownParser, plaintextParser];
  }

  async parse(source: PlayableContentImportSource): Promise<readonly RawImportItem[]> {
    const normalizedFileName = source.fileName.toLowerCase();
    const hasFileExtension = normalizedFileName.includes('.');
    const parseSource = hasFileExtension
      ? source
      : createBufferedPlayableContentImportSource(source.fileName, await source.readAll());
    const parser = await this.resolveParser(parseSource);

    if (!parser) {
      throw new PlayableContentImportUnsupportedFormatError({
        fileName: source.fileName,
      });
    }

    return parser.parse(parseSource);
  }

  private async resolveParser(source: PlayableContentImportSource): Promise<PlayableContentImportFormatParser | null> {
    for (const parser of this.parsers) {
      if (await parser.canParse(source)) {
        return parser;
      }
    }

    return null;
  }
}
