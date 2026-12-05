import { PartyRole, PartyStatus } from '@pleey/domain/party';
import 'reflect-metadata';
import { GameIdentifier } from '@pleey/backend-games/application';
import { CreatePartyUseCase, ListPartiesUseCase } from '@pleey/backend-parties/application';
import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { describe, expect, it, vi } from 'vitest';
import { PartyManagementResolver } from './party-management-resolver.js';
import { CreatePartyInput } from './types/create-party-input.js';
import { ListPartiesInput } from './types/list-parties-input.js';

const gameIdentifier = new GameIdentifier();
const HOST_USER_ID = backendTestIdentifiers.user(42);

describe('PartyManagementResolver', () => {
  function arrangeResolver() {
    const createPartyUseCase = {
      execute: vi.fn().mockResolvedValue({
        partyId: backendTestIdentifiers.party(14),
        gameId: backendTestIdentifiers.game(11),
        pin: '123456',
        status: PartyStatus.WAITING,
        role: PartyRole.HOST,
        createdAt: new Date('2026-03-12T00:00:00.000Z'),
      }),
    };
    const listPartiesUseCase = {
      execute: vi.fn().mockResolvedValue({
        items: [
          {
            partyId: backendTestIdentifiers.party(14),
            gameId: backendTestIdentifiers.game(11),
            pin: '123456',
            status: PartyStatus.WAITING,
            role: PartyRole.HOST,
            createdAt: new Date('2026-03-12T00:00:00.000Z'),
          },
        ],
        totalCount: 1,
        overallCount: 1,
        page: 1,
        pageSize: 25,
        totalPages: 1,
      }),
    };
    const resolver = new PartyManagementResolver(
      createPartyUseCase as unknown as CreatePartyUseCase,
      listPartiesUseCase as unknown as ListPartiesUseCase,
      gameIdentifier,
    );

    return { resolver, createPartyUseCase, listPartiesUseCase };
  }

  it('maps createParty to the host-authenticated use case input', async () => {
    // Arrange
    const { resolver, createPartyUseCase } = arrangeResolver();
    const input = new CreatePartyInput();
    input.gameId = backendTestIdentifiers.game(11);
    input.privatePartyPassword = 'secret42';
    input.themeIdOverride = 'solar-grid';

    // Act
    const result = await resolver.createParty(input, {
      req: {
        session: { session: { id: 'synthetic-current-session' } },
        user: {
          id: HOST_USER_ID,
        },
      },
    });

    // Assert
    expect(createPartyUseCase.execute).toHaveBeenCalledWith({
      gameId: backendTestIdentifiers.game(11),
      hostUserId: HOST_USER_ID,
      sessionId: 'synthetic-current-session',
      privatePartyPassword: 'secret42',
      themeIdOverride: 'solar-grid',
    });
    expect(result.partyId).toBe(backendTestIdentifiers.party(14));
  });

  it('maps listParties to the authenticated user input', async () => {
    // Arrange
    const { resolver, listPartiesUseCase } = arrangeResolver();
    const input = new ListPartiesInput();
    input.page = 2;
    input.pageSize = 10;

    // Act
    const result = await resolver.listParties(input, {
      req: {
        session: { session: { id: 'synthetic-current-session' } },
        user: {
          id: HOST_USER_ID,
        },
      },
    });

    // Assert
    expect(listPartiesUseCase.execute).toHaveBeenCalledWith({
      page: 2,
      pageSize: 10,
      userId: HOST_USER_ID,
    });
    expect(result).toEqual({
      items: [
        {
          partyId: backendTestIdentifiers.party(14),
          gameId: backendTestIdentifiers.game(11),
          pin: '123456',
          status: PartyStatus.WAITING,
          role: PartyRole.HOST,
          createdAt: new Date('2026-03-12T00:00:00.000Z'),
        },
      ],
      totalCount: 1,
      overallCount: 1,
      page: 1,
      pageSize: 25,
      totalPages: 1,
    });
  });
});
