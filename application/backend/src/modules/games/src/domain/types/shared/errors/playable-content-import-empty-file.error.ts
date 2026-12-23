import { PlayableContentImportParserErrorCode } from './import-parser.error.js';
import { PlayableContentImportParserError } from './playable-content-import-parser.error.js';

export class PlayableContentImportEmptyFileError extends PlayableContentImportParserError {
  constructor(context?: Record<string, unknown>) {
    super(PlayableContentImportParserErrorCode.EMPTY_FILE, context);
  }
}
