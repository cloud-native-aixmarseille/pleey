import { Injectable } from '@nestjs/common';
import { UuidV7IdentifierParser } from '@pleey/backend-primitives/identifiers';
import type { OrganizationMemberId } from '../../../../domain/organizations/entities/organization-member.js';

@Injectable()
export class OrganizationMemberIdentifier extends UuidV7IdentifierParser<OrganizationMemberId> {
  constructor() {
    super('OrganizationMemberId');
  }
}
