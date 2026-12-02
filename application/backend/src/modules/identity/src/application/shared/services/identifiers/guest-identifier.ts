import { Injectable } from '@nestjs/common';
import { UuidV7IdentifierParser } from '@pleey/backend-primitives/identifiers';
import type { GuestId } from '@pleey/domain/identity';

@Injectable()
export class GuestIdentifier extends UuidV7IdentifierParser<GuestId> {
  constructor() {
    super('GuestId');
  }
}
