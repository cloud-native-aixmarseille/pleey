import { PlayableContentImportParserErrorCode } from './import-parser.error.js';
import { PlayableContentImportParserError } from './playable-content-import-parser.error.js';

export class PlayableContentImportUnsupportedFormatError extends PlayableContentImportParserError {
  constructor(context?: Record<string, unknown>) {
    super(PlayableContentImportParserErrorCode.UNSUPPORTED_FORMAT, context);
  }
}
