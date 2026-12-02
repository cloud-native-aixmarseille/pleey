import { Injectable } from '@nestjs/common';
import { UuidV7IdentifierParser } from '@pleey/backend-primitives/identifiers';
import type { ProjectId } from '../../../../domain/projects/entities/project.js';

@Injectable()
export class ProjectIdentifier extends UuidV7IdentifierParser<ProjectId> {
  constructor() {
    super('ProjectId');
  }
}
