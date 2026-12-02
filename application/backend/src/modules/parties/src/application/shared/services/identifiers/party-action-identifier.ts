import { Injectable } from '@nestjs/common';
import { UuidV7IdentifierParser } from '@pleey/backend-primitives/identifiers';
import type { PartyActionId } from '@pleey/domain/party';

@Injectable()
export class PartyActionIdentifier extends UuidV7IdentifierParser<PartyActionId> {
  constructor() {
    super('PartyActionId');
  }
}
