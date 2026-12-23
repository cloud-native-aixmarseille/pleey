import { DomainError } from './domain-error.js';
import { IDENTIFIER_PARSER_ERROR_DEFINITIONS, IdentifierParserErrorCode } from './identifier-parser-error-code.js';

export class InvalidIdentifierValueError extends DomainError<IdentifierParserErrorCode> {
  constructor(context?: Record<string, unknown>) {
    super(IDENTIFIER_PARSER_ERROR_DEFINITIONS[IdentifierParserErrorCode.INVALID_VALUE], context);
  }
}
