import { Injectable } from '@nestjs/common';
import { UuidV7IdentifierParser } from '@pleey/backend-primitives/identifiers';
import type { PartyStageId } from '@pleey/domain/party';

@Injectable()
export class PartyStageIdentifier extends UuidV7IdentifierParser<PartyStageId> {
  constructor() {
    super('PartyStageId');
  }
}
