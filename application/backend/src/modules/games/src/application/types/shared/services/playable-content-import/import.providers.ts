import { PlayableContentValuePolicy } from '@pleey/domain/game';
import { CsvPlayableContentImportFormatParser } from './csv-playable-content-import-format-parser.js';
import { JsonPlayableContentImportFormatParser } from './json-playable-content-import-format-parser.js';
import { MarkdownPlayableContentImportFormatParser } from './markdown-playable-content-import-format-parser.js';
import { PlaintextPlayableContentImportFormatParser } from './plaintext-playable-content-import-format-parser.js';
import { PlayableContentImportParser } from './playable-content-import-parser.js';
import { PlayableContentImportParserContainer } from './playable-content-import-parser-container.js';
import { TrueFalseImportValueParser } from './true-false-import-value-parser.js';

export const playableContentImportProviders = [
  PlayableContentValuePolicy,
  TrueFalseImportValueParser,
  CsvPlayableContentImportFormatParser,
  JsonPlayableContentImportFormatParser,
  MarkdownPlayableContentImportFormatParser,
  PlaintextPlayableContentImportFormatParser,
  PlayableContentImportParserContainer,
  PlayableContentImportParser,
] as const;
