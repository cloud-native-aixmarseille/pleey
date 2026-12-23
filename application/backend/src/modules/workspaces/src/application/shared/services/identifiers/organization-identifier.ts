import { Injectable } from '@nestjs/common';
import { UuidV7IdentifierParser } from '@pleey/backend-primitives/identifiers';
import type { OrganizationId } from '../../../../domain/organizations/entities/organization.js';

@Injectable()
export class OrganizationIdentifier extends UuidV7IdentifierParser<OrganizationId> {
  constructor() {
    super('OrganizationId');
  }
}
