import { Injectable } from '@nestjs/common';
import { UuidV7IdentifierParser } from '@pleey/backend-primitives/identifiers';
import type { GameId } from '@pleey/domain/game';

@Injectable()
export class GameIdentifier extends UuidV7IdentifierParser<GameId> {
  constructor() {
    super('GameId');
  }
}
