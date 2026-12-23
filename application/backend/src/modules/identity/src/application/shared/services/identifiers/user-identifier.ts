import { Injectable } from '@nestjs/common';
import { UuidV7IdentifierParser } from '@pleey/backend-primitives/identifiers';
import type { UserId } from '../../../../domain/entities/user.js';

@Injectable()
export class UserIdentifier extends UuidV7IdentifierParser<UserId> {
  constructor() {
    super('UserId');
  }
}
