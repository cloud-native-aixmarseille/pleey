import { Injectable } from '@nestjs/common';
import { PrismaService } from '@pleey/backend-database/runtime';
import type { GameId } from '@pleey/domain/game';
import type { GameTypePartyStageConfigurationProvider } from '../shared/game-type-party-stage-configuration-provider-registry.js';

@Injectable()
export class QuizPartyStageConfigurationResolver implements GameTypePartyStageConfigurationProvider {
  constructor(private readonly prisma: PrismaService) {}

  async getStageCount(gameId: GameId): Promise<number> {
    const game = await this.prisma.game.findFirst({
      where: {
        id: gameId,
        deletedAt: null,
      },
      select: {
        quiz: {
          where: {
            deletedAt: null,
          },
          select: {
            questions: {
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

    return game?.quiz?.questions.length ?? 0;
  }
}
