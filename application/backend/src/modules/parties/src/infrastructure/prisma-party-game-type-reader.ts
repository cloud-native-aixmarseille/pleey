import { Injectable } from '@nestjs/common';
import { PrismaService } from '@pleey/backend-database/runtime';
import { GameTypeParser } from '@pleey/backend-games/api';
import type { GameType } from '@pleey/domain/game';
import type { PartyId } from '@pleey/domain/party';
import { PartyGameTypeReaderPort } from '../application/shared/ports/party-game-type-reader.port.js';

@Injectable()
export class PrismaPartyGameTypeReader extends PartyGameTypeReaderPort {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gameTypeParser: GameTypeParser,
  ) {
    super();
  }

  async findGameTypeByPartyId(partyId: PartyId): Promise<GameType | null> {
    const party = await this.prisma.party.findFirst({
      where: {
        id: partyId,
        deletedAt: null,
      },
      select: {
        game: {
          select: {
            type: true,
          },
        },
      },
    });

    if (typeof party?.game.type !== 'string') {
      return null;
    }

    return this.gameTypeParser.parseOrNull(party.game.type);
  }
}
