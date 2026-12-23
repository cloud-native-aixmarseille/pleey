import { PlayableContentImportParserErrorCode } from './import-parser.error.js';
import { PlayableContentImportParserError } from './playable-content-import-parser.error.js';

export class PlayableContentImportInvalidFileError extends PlayableContentImportParserError {
  constructor(context?: Record<string, unknown>) {
    super(PlayableContentImportParserErrorCode.INVALID_FILE, context);
  }
}
