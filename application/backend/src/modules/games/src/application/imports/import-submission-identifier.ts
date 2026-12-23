import { Injectable } from '@nestjs/common';
import { UuidV7IdentifierParser } from '@pleey/backend-primitives/identifiers';
import type { ImportSubmissionId } from '../../domain/imports/entities/import-submission.js';

@Injectable()
export class ImportSubmissionIdentifier extends UuidV7IdentifierParser<ImportSubmissionId> {
  constructor() {
    super('ImportSubmissionId');
  }
}
