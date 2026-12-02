import { Injectable } from '@nestjs/common';
import { PrismaService } from '@pleey/backend-database/runtime';
import type { GameId } from '@pleey/domain/game';
import type { GameTypePartyStageConfigurationProvider } from '../shared/game-type-party-stage-configuration-provider-registry.js';

@Injectable()
export class PredictionPartyStageConfigurationResolver implements GameTypePartyStageConfigurationProvider {
  constructor(private readonly prisma: PrismaService) {}

  async getStageCount(gameId: GameId): Promise<number> {
    const game = await this.prisma.game.findFirst({
      where: {
        id: gameId,
        deletedAt: null,
      },
      select: {
        prediction: {
          where: {
            deletedAt: null,
          },
          select: {
            prompts: {
              where: {
                deletedAt: null,
              },
              select: {
                id: true,
              },
            },
          },
        },
      },
    });

    return game?.prediction?.prompts.length ?? 0;
  }
}
