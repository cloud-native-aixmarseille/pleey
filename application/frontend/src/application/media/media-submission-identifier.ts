import { UuidV7IdentifierParser } from '../shared/services/identifier-parser/uuid-v7-identifier-parser';
export class MediaSubmissionIdentifier extends UuidV7IdentifierParser<string> {
  constructor() {
    super('mediaSubmissionId');
  }
}
