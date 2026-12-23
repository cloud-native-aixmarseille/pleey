import { Injectable } from '@nestjs/common';
import { UuidV7IdentifierParser } from '@pleey/backend-primitives/identifiers';
import type { PartyId } from '@pleey/domain/party';

@Injectable()
export class PartyIdentifier extends UuidV7IdentifierParser<PartyId> {
  constructor() {
    super('PartyId');
  }
}
