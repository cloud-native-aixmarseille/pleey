import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { GameErrorCode } from '@pleey/domain/errors';
import { PartyPlayerKind, PartyStatus } from '@pleey/domain/party';
import { describe, expect, it, vi } from 'vitest';
import { KickPartyPlayerUseCase } from './kick-party-player-use-case.js';

describe('KickPartyPlayerUseCase', () => {
  it('removes the targeted player and republishes the party observation', async () => {
    // Arrange
    const hostPartyRuntimeControl = {
      findPartyRuntimeByPartyId: vi.fn().mockResolvedValue({
        context: null,
        gameId: backendTestIdentifiers.game(17),
        hostUserId: backendTestIdentifiers.user(7),
        partyId: backendTestIdentifiers.party(44),
        status: PartyStatus.WAITING,
      }),
      removePartyPlayer: vi.fn().mockResolvedValue(true),
    };
    const broadcastPartyObservationUseCase = {
      execute: vi.fn().mockResolvedValue(undefined),
    };
    const useCase = new KickPartyPlayerUseCase(
      hostPartyRuntimeControl as never,
      broadcastPartyObservationUseCase as never,
    );

    // Act
    await useCase.execute({
      hostUserId: backendTestIdentifiers.user(7),
      partyId: backendTestIdentifiers.party(44),
      playerIdentity: {
        kind: PartyPlayerKind.GUEST,
        guestId: backendTestIdentifiers.guest('guest-7'),
      },
    });

    // Assert
    expect(hostPartyRuntimeControl.removePartyPlayer).toHaveBeenCalledWith({
      partyId: backendTestIdentifiers.party(44),
      playerIdentity: {
        kind: PartyPlayerKind.GUEST,
        guestId: backendTestIdentifiers.guest('guest-7'),
      },
    });
    expect(broadcastPartyObservationUseCase.execute).toHaveBeenCalledWith({
      partyId: backendTestIdentifiers.party(44),
    });
  });

  it('rejects non-host callers', async () => {
    // Arrange
    const useCase = new KickPartyPlayerUseCase(
      {
        findPartyRuntimeByPartyId: vi.fn().mockResolvedValue({
          context: null,
          gameId: backendTestIdentifiers.game(17),
          hostUserId: backendTestIdentifiers.user(3),
          partyId: backendTestIdentifiers.party(44),
          status: PartyStatus.WAITING,
        }),
        removePartyPlayer: vi.fn(),
      } as never,
      { execute: vi.fn() } as never,
    );

    // Act + Assert
    await expect(
      useCase.execute({
        hostUserId: backendTestIdentifiers.user(7),
        partyId: backendTestIdentifiers.party(44),
        playerIdentity: {
          kind: PartyPlayerKind.USER,
          userId: backendTestIdentifiers.user(9),
        },
      }),
    ).rejects.toThrow(GameErrorCode.HOST_PARTY_CONTROL_FORBIDDEN);
  });
});
