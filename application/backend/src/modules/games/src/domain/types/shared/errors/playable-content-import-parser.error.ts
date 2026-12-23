import { DomainError } from '@pleey/backend-primitives/errors';
import {
  PLAYABLE_CONTENT_IMPORT_PARSER_ERROR_DEFINITIONS,
  PlayableContentImportParserErrorCode,
} from './import-parser.error.js';

export abstract class PlayableContentImportParserError extends DomainError<PlayableContentImportParserErrorCode> {
  protected constructor(code: PlayableContentImportParserErrorCode, context?: Record<string, unknown>) {
    super(PLAYABLE_CONTENT_IMPORT_PARSER_ERROR_DEFINITIONS[code], context);
  }
}
