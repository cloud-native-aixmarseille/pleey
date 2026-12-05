import { UuidV7IdentifierParser } from '../../shared/services/identifier-parser/uuid-v7-identifier-parser';

export class ImportSubmissionIdentifier extends UuidV7IdentifierParser<string> {
  constructor() {
    super('importSubmissionId');
  }
}
