import { PartyRole, PartyStatus } from '@pleey/domain/party';
import 'reflect-metadata';
import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { describe, expect, it, vi } from 'vitest';
import { ListPartiesUseCase } from './list-parties-use-case.js';

const USER_ID = backendTestIdentifiers.user(42);

describe('ListPartiesUseCase', () => {
  function arrangeUseCase() {
    const partyManagement = {
      listUserParties: vi.fn().mockResolvedValue({
        items: [
          {
            partyId: backendTestIdentifiers.party(10),
            gameId: backendTestIdentifiers.game(17),
            pin: '123456',
            status: PartyStatus.WAITING,
            role: PartyRole.HOST,
            createdAt: new Date('2026-04-13T09:00:00.000Z'),
          },
        ],
        totalCount: 1,
        overallCount: 1,
        page: 1,
        pageSize: 25,
        totalPages: 1,
      }),
    };
    const useCase = new ListPartiesUseCase(partyManagement as never);

    return { useCase, partyManagement };
  }

  it('lists all host-owned and player-related parties for the authenticated user', async () => {
    // Arrange
    const { useCase, partyManagement } = arrangeUseCase();

    // Act
    const result = await useCase.execute({ userId: USER_ID });

    // Assert
    expect(partyManagement.listUserParties).toHaveBeenCalledWith({
      userId: USER_ID,
    });
    expect(result.items).toHaveLength(1);
  });
});
