import { Inject, Injectable } from '@nestjs/common';
import { PasswordService } from '@pleey/backend-identity/api';
import type { PartyPlayerIdentity } from '@pleey/domain/party';
import { PartyPlayerKind, PartyStatus } from '@pleey/domain/party';
import { GuestPlayerRejoinNotFoundError } from '../../../domain/errors/guest-player-rejoin-not-found.error.js';
import { GuestUsernameRequiredError } from '../../../domain/errors/guest-username-required.error.js';
import {
  PartyCommandNotAvailableError,
  PartyNotFoundError,
  PlayerAlreadyInActivePartyError,
} from '../../../domain/errors/index.js';
import { InvalidPartyPasswordError } from '../../../domain/errors/invalid-party-password.error.js';
import { JoinedPartyPlayerNotFoundError } from '../../../domain/errors/joined-party-player-not-found.error.js';
import { MissingPartyPasswordError } from '../../../domain/errors/missing-party-password.error.js';
import { PartyGuestCredentialPort } from '../../../domain/player/ports/party-guest-credential.port.js';
import { BroadcastPartyObservationUseCase } from '../../shared/use-cases/broadcast-party-observation-use-case.js';
import type { JoinPartyDto } from '../dto/join-party.dto.js';
import type { JoinPartyResultDto } from '../dto/join-party-result.dto.js';
import { PlayerPartyRuntimePort } from '../ports/player-party-runtime.port.js';

@Injectable()
export class JoinPartyUseCase {
  constructor(
    private readonly guestCredentials: PartyGuestCredentialPort,
    @Inject(PlayerPartyRuntimePort)
    private readonly playerPartyRuntime: PlayerPartyRuntimePort,
    private readonly broadcastPartyObservationUseCase: BroadcastPartyObservationUseCase,
    @Inject(PasswordService)
    private readonly passwordService: Pick<PasswordService, 'compare'>,
  ) {}

  async execute(input: JoinPartyDto): Promise<JoinPartyResultDto> {
    const party = await this.playerPartyRuntime.findPartyByPin(input.pin);
    const avatarSeed = input.avatarSeed?.trim() || undefined;

    if (!party) {
      throw new PartyNotFoundError({ requestedPin: input.pin });
    }

    const persistedPlayerIdentity = this.resolvePersistedPlayerIdentity(input);
    const existingPlayer = persistedPlayerIdentity
      ? await this.playerPartyRuntime.findPartyPlayer({
          partyId: party.partyId,
          playerIdentity: persistedPlayerIdentity,
        })
      : null;
    const guestId = input.playerIdentity.kind === PartyPlayerKind.GUEST ? input.playerIdentity.guestId : undefined;
    const verifiedGuestRecovery =
      guestId !== undefined &&
      existingPlayer !== null &&
      this.guestCredentials.verify(input.guestCredential ?? '', {
        partyId: party.partyId,
        guestId,
        joinedAt: existingPlayer.joinedAt,
      });

    if (guestId !== undefined && !verifiedGuestRecovery) {
      throw new GuestPlayerRejoinNotFoundError({ partyId: party.partyId });
    }

    if (party.privatePartyPasswordHash && !verifiedGuestRecovery) {
      const password = input.partyPassword?.trim() ?? '';
      if (password.length === 0) throw new MissingPartyPasswordError({ partyId: party.partyId });
      if (!(await this.passwordService.compare(password, party.privatePartyPasswordHash))) {
        throw new InvalidPartyPasswordError({ partyId: party.partyId });
      }
    }

    const isNewPlayerBlockedFromActiveParty =
      party.status !== PartyStatus.WAITING && !existingPlayer && !party.settings.allowJoiningAfterStart;

    if (isNewPlayerBlockedFromActiveParty) {
      throw new PartyCommandNotAvailableError({
        isRejoin: existingPlayer !== null,
        partyId: party.partyId,
        partyStatus: party.status,
      });
    }

    if (input.playerIdentity.kind === PartyPlayerKind.USER) {
      const activeParty = await this.playerPartyRuntime.findActivePartyByUserId(input.playerIdentity.userId);

      if (activeParty && activeParty.partyId !== party.partyId) {
        throw new PlayerAlreadyInActivePartyError({
          activePartyId: activeParty.partyId,
          requestedPartyId: party.partyId,
          userId: input.playerIdentity.userId,
        });
      }

      await this.playerPartyRuntime.ensureAuthenticatedPlayer({
        partyId: party.partyId,
        userId: input.playerIdentity.userId,
      });

      return this.resolveJoinedPlayer({
        party,
        playerCommand: { partyId: party.partyId, playerIdentity: input.playerIdentity },
      });
    }

    const username = input.username.trim();
    const isPersistedGuestRejoin = input.playerIdentity.guestId !== undefined;

    if (isPersistedGuestRejoin && !existingPlayer) {
      throw new GuestPlayerRejoinNotFoundError({
        guestId: input.playerIdentity.guestId,
        partyId: party.partyId,
      });
    }

    if (!isPersistedGuestRejoin && username.length === 0) {
      throw new GuestUsernameRequiredError({ partyId: party.partyId });
    }

    // Enforce single-session rule: check if this guest is already in a different active party
    if (isPersistedGuestRejoin) {
      const activeParty = await this.playerPartyRuntime.findActivePartyByGuestId(input.playerIdentity.guestId);

      if (activeParty && activeParty.partyId !== party.partyId) {
        throw new PlayerAlreadyInActivePartyError({
          activePartyId: activeParty.partyId,
          guestId: input.playerIdentity.guestId,
          requestedPartyId: party.partyId,
        });
      }
    }

    const guestPlayer = await this.playerPartyRuntime.ensureGuestPlayer({
      ...(avatarSeed ? { avatarSeed } : {}),
      partyId: party.partyId,
      guestId: input.playerIdentity.guestId ?? null,
      username,
    });

    return this.resolveJoinedPlayer({
      party,
      playerCommand: { partyId: party.partyId, playerIdentity: guestPlayer },
    });
  }

  private async resolveJoinedPlayer({
    party,
    playerCommand,
  }: {
    readonly party: Awaited<ReturnType<PlayerPartyRuntimePort['findPartyByPin']>>;
    readonly playerCommand: Parameters<PlayerPartyRuntimePort['findPartyPlayer']>[0];
  }): Promise<JoinPartyResultDto> {
    if (!party) {
      throw new PartyNotFoundError({ requestedPartyId: playerCommand.partyId });
    }

    const player = await this.playerPartyRuntime.findPartyPlayer(playerCommand);

    if (!player) {
      throw new JoinedPartyPlayerNotFoundError({
        partyId: playerCommand.partyId,
        playerIdentity: playerCommand.playerIdentity,
      });
    }

    await this.broadcastPartyObservationUseCase.execute({ partyId: party.partyId });

    return {
      guestCredential:
        player.identity.kind === PartyPlayerKind.GUEST
          ? this.guestCredentials.issue({
              partyId: party.partyId,
              guestId: player.identity.guestId,
              joinedAt: player.joinedAt,
            })
          : undefined,
      gameId: party.gameId,
      player,
      partyId: party.partyId,
      pin: party.pin,
    };
  }

  private resolvePersistedPlayerIdentity(input: JoinPartyDto): PartyPlayerIdentity | null {
    if (input.playerIdentity.kind === PartyPlayerKind.USER) {
      return input.playerIdentity;
    }

    if (input.playerIdentity.guestId === undefined) {
      return null;
    }

    return {
      kind: PartyPlayerKind.GUEST,
      guestId: input.playerIdentity.guestId,
    };
  }
}
