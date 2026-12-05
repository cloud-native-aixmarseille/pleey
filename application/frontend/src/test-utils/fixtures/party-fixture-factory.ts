import type { GameId } from '@pleey/domain/game';
import { GameType } from '@pleey/domain/game';
import type { PartyId, PartyPin } from '@pleey/domain/party';
import { DEFAULT_PARTY_SETTINGS, PartyRole, PartyStatus } from '@pleey/domain/party';
import { PartyIdentifier } from '../../application/game/party/shared/services/identifiers/party-identifier';
import { PartyPinIdentifier } from '../../application/game/party/shared/services/identifiers/party-pin-identifier';
import { GameIdentifier } from '../../application/game/shared/services/identifiers/game-identifier';
import type { HostPartyPermissions } from '../../domains/game/party/host/value-objects/host-party-permissions';
import { HostPartyDisabledReason } from '../../domains/game/party/host/value-objects/host-party-permissions';
import type { Party } from '../../domains/game/party/shared/entities/party';
import type { PartyHost } from '../../domains/game/party/shared/entities/party-host';
import type { PartyObservation } from '../../domains/game/party/shared/entities/party-observation';
import type { PartyObservationPlayer } from '../../domains/game/party/shared/entities/party-observation-player';
import { ThemeFixtureFactory } from './theme-fixture-factory';
import { coerceUuidV7TestValue } from './uuid-v7-test-value';

const gameIdentifier = new GameIdentifier();
const partyIdentifier = new PartyIdentifier();
const partyPinIdentifier = new PartyPinIdentifier();

interface PartyOverrides extends Omit<Partial<Party>, 'partyId' | 'gameId' | 'pin'> {
  readonly partyId?: number | PartyId;
  readonly gameId?: number | GameId;
  readonly pin?: string | PartyPin;
}

type PartyHostOverrides = {
  readonly avatarUri?: string | null;
  readonly username?: string;
};

interface PartyObservationOverrides extends Omit<Partial<PartyObservation>, 'partyId' | 'pin' | 'host' | 'players'> {
  readonly partyId?: number | PartyId;
  readonly pin?: string | PartyPin;
  readonly host?: PartyHost;
  readonly players?: readonly PartyObservationPlayer[];
}

type PartyObservationPlayerOverrides = {
  readonly avatarUri?: string | null;
  readonly correctStages?: number;
  readonly participantId?: number | string;
  readonly previousTotalScore?: number;
  readonly previousCorrectStages?: number;
  readonly isCurrentPlayer?: boolean;
  readonly isLive?: boolean;
  readonly totalScore?: number;
  readonly username?: string;
};

export class PartyFixtureFactory {
  createParty(overrides: PartyOverrides = {}): Party {
    const { partyId, gameId, pin, ...restOverrides } = overrides;

    return {
      partyId:
        partyId === undefined
          ? partyIdentifier.parse(coerceUuidV7TestValue(1))
          : typeof partyId === 'number'
            ? partyIdentifier.parse(coerceUuidV7TestValue(partyId))
            : partyId,
      gameId:
        gameId === undefined
          ? gameIdentifier.parse(coerceUuidV7TestValue(17))
          : typeof gameId === 'number'
            ? gameIdentifier.parse(coerceUuidV7TestValue(gameId))
            : gameId,
      pin: pin === undefined ? partyPinIdentifier.parse('AB12CD') : partyPinIdentifier.parse(pin),
      status: PartyStatus.WAITING,
      role: PartyRole.HOST,
      createdAt: '2026-04-22T10:00:00.000Z',
      ...restOverrides,
    };
  }

  createHost(overrides: PartyHostOverrides = {}): PartyHost {
    return {
      avatarUri: overrides.avatarUri ?? '/avatars/host.png',
      username: overrides.username ?? 'Host',
    };
  }

  createObservationPlayer(overrides: PartyObservationPlayerOverrides = {}): PartyObservationPlayer {
    return {
      avatarUri: overrides.avatarUri ?? '/avatars/player.png',
      correctStages: overrides.correctStages ?? 0,
      participantId: coerceUuidV7TestValue(overrides.participantId ?? 11),
      previousTotalScore: overrides.previousTotalScore ?? 0,
      previousCorrectStages: overrides.previousCorrectStages ?? 0,
      isCurrentPlayer: overrides.isCurrentPlayer ?? false,
      isLive: overrides.isLive ?? true,
      totalScore: overrides.totalScore ?? 0,
      username: overrides.username ?? 'Neo',
    };
  }

  createAllowedHostPermissions(): HostPartyPermissions {
    return {
      startParty: { allowed: true, reason: null },
      endParty: { allowed: true, reason: null },
      advanceStage: { allowed: true, reason: null },
      restartStage: { allowed: true, reason: null },
      rewindStage: { allowed: true, reason: null },
      rewindParty: { allowed: true, reason: null },
      pauseParty: { allowed: true, reason: null },
      resumeParty: { allowed: true, reason: null },
      revealStageResult: { allowed: true, reason: null },
    };
  }

  createHostPermissions(overrides: Partial<HostPartyPermissions> = {}): HostPartyPermissions {
    return {
      startParty: { allowed: true, reason: null },
      endParty: { allowed: true, reason: null },
      advanceStage: { allowed: false, reason: HostPartyDisabledReason.UNAVAILABLE },
      restartStage: { allowed: false, reason: HostPartyDisabledReason.UNAVAILABLE },
      rewindStage: { allowed: false, reason: HostPartyDisabledReason.UNAVAILABLE },
      rewindParty: { allowed: false, reason: HostPartyDisabledReason.UNAVAILABLE },
      pauseParty: { allowed: false, reason: HostPartyDisabledReason.UNAVAILABLE },
      resumeParty: { allowed: false, reason: HostPartyDisabledReason.UNAVAILABLE },
      revealStageResult: { allowed: false, reason: HostPartyDisabledReason.UNAVAILABLE },
      ...overrides,
    };
  }

  createPartyObservation(overrides: PartyObservationOverrides = {}): PartyObservation {
    const { partyId, pin, host, players, ...restOverrides } = overrides;

    return {
      partyId:
        partyId === undefined
          ? partyIdentifier.parse(coerceUuidV7TestValue(9))
          : typeof partyId === 'number'
            ? partyIdentifier.parse(coerceUuidV7TestValue(partyId))
            : partyId,
      gameType: GameType.Quiz,
      pin: pin === undefined ? partyPinIdentifier.parse('AB12CD') : partyPinIdentifier.parse(pin),
      status: PartyStatus.WAITING,
      settings: DEFAULT_PARTY_SETTINGS,
      themeDocument: new ThemeFixtureFactory().createDocument(),
      context: null,
      isObserverHost: false,
      roundExecutionId: null,
      roundState: '',
      canControl: true,
      scoringExcluded: false,
      passwordResetRequired: false,
      mediaUnavailable: false,
      permissions: this.createHostPermissions(),
      host: host ?? this.createHost(),
      players: players ?? [
        this.createObservationPlayer({
          participantId: 11,
          isCurrentPlayer: true,
          isLive: true,
          username: 'Neo',
        }),
      ],
      ...restOverrides,
    };
  }
}
