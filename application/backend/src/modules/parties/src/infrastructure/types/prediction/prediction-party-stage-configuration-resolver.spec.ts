import { type PrismaService } from '@pleey/backend-database/runtime';
import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { describe, expect, it, vi } from 'vitest';
import { PredictionPartyStageConfigurationResolver } from './prediction-party-stage-configuration-resolver.js';

describe('PredictionPartyStageConfigurationResolver', () => {
  it('counts active prediction prompts as party runtime stages', async () => {
    // Arrange
    const prisma = {
      game: {
        findFirst: vi.fn().mockResolvedValue({
          prediction: {
            prompts: [{ id: 1 }, { id: 2 }, { id: 3 }],
          },
        }),
      },
    } as unknown as PrismaService;
    const resolver = new PredictionPartyStageConfigurationResolver(prisma);

    // Act
    const stageCount = await resolver.getStageCount(backendTestIdentifiers.game(77));

    // Assert
    expect(stageCount).toBe(3);
    expect(prisma.game.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({
          prediction: expect.objectContaining({
            select: expect.objectContaining({
              prompts: expect.objectContaining({
                where: { deletedAt: null },
              }),
            }),
            where: { deletedAt: null },
          }),
        }),
      }),
    );
  });
});
