import { Inject, Injectable } from '@nestjs/common';
import { PrismaPartySettingsMapper } from '@pleey/backend-database/mapping';
import { PrismaService } from '@pleey/backend-database/runtime';
import { GameIdentifier } from '@pleey/backend-games/api';
import { GuestIdentifier, GuestProfiles, UserIdentifier } from '@pleey/backend-identity/api';
import { type UserId } from '@pleey/domain/identity';
import type { GuestPartyPlayerIdentity, PartyPin } from '@pleey/domain/party';
import { PartyPlayerKind } from '@pleey/domain/party';
import { v7 as uuidv7 } from 'uuid';
import {
  type ActivePlayerPartySession,
  type EnsureAuthenticatedPlayerCommand,
  type EnsureGuestPlayerCommand,
  type FindPartyPlayerCommand,
  type PartyJoinTarget,
  PlayerPartyRuntimePort,
  type RemovePartyPlayerCommand,
} from '../application/player/ports/player-party-runtime.port.js';
import { PartyIdentifier } from '../application/shared/services/identifiers/party-identifier.js';
import { PartyPinIdentifier } from '../application/shared/services/identifiers/party-pin-identifier.js';
import { PrismaPartyPlayerRemovalService } from './services/prisma-party-player-removal.service.js';
import { PrismaPartyReadModelMapper } from './services/prisma-party-read-model-mapper.js';

const ACTIVE_PARTY_STATUSES = ['waiting', 'active', 'paused'] as const;

@Injectable()
export class PrismaPlayerPartyRuntimeAdapter extends PlayerPartyRuntimePort {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(GuestProfiles)
    private readonly guestRepository: GuestProfiles,
    private readonly gameIdentifier: GameIdentifier,
    private readonly guestIdentifier: GuestIdentifier,
    private readonly partyReadModelMapper: PrismaPartyReadModelMapper,
    private readonly partyPlayerRemovalService: PrismaPartyPlayerRemovalService,
    private readonly partyIdentifier: PartyIdentifier,
    private readonly partyPinIdentifier: PartyPinIdentifier,
    private readonly userIdentifier: UserIdentifier,
    private readonly partySettingsMapper: PrismaPartySettingsMapper,
  ) {
    super();
  }

  async findPartyByPin(pin: PartyPin): Promise<PartyJoinTarget | null> {
    const party = await this.prisma.party.findFirst({
      where: {
        pin,
        deletedAt: null,
      },
      select: {
        id: true,
        gameId: true,
        hostId: true,
        passwordHash: true,
        pin: true,
        settings: true,
        status: true,
      },
    });

    if (!party) {
      return null;
    }

    return {
      partyId: this.partyIdentifier.parse(party.id),
      gameId: this.gameIdentifier.parse(party.gameId),
      hostUserId: this.userIdentifier.parse(party.hostId),
      privatePartyPasswordHash: party.passwordHash,
      pin: this.partyPinIdentifier.parse(party.pin),
      settings: this.partySettingsMapper.toPartySettings(party.settings),
      status: this.partyReadModelMapper.toPartyStatus(party.status),
    };
  }

  async findActivePartyByUserId(userId: UserId): Promise<ActivePlayerPartySession | null> {
    const party = await this.prisma.party.findFirst({
      where: {
        deletedAt: null,
        game: {
          deletedAt: null,
        },
        scores: {
          some: {
            userId,
            deletedAt: null,
          },
        },
        status: {
          in: [...ACTIVE_PARTY_STATUSES],
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
      select: {
        id: true,
        gameId: true,
        pin: true,
        status: true,
      },
    });

    if (!party) {
      return null;
    }

    return {
      partyId: this.partyIdentifier.parse(party.id),
      gameId: this.gameIdentifier.parse(party.gameId),
      pin: this.partyPinIdentifier.parse(party.pin),
      status: this.partyReadModelMapper.toPartyStatus(party.status),
    };
  }

  async findActivePartyByGuestId(guestId: string): Promise<ActivePlayerPartySession | null> {
    const party = await this.prisma.party.findFirst({
      where: {
        deletedAt: null,
        game: {
          deletedAt: null,
        },
        scores: {
          some: {
            guestId,
            deletedAt: null,
          },
        },
        status: {
          in: [...ACTIVE_PARTY_STATUSES],
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
      select: {
        id: true,
        gameId: true,
        pin: true,
        status: true,
      },
    });

    if (!party) {
      return null;
    }

    return {
      partyId: this.partyIdentifier.parse(party.id),
      gameId: this.gameIdentifier.parse(party.gameId),
      pin: this.partyPinIdentifier.parse(party.pin),
      status: this.partyReadModelMapper.toPartyStatus(party.status),
    };
  }

  async findPartyPlayer(command: FindPartyPlayerCommand) {
    if (command.playerIdentity.kind === PartyPlayerKind.USER) {
      const scores = await this.prisma.score.findMany({
        where: {
          partyId: command.partyId,
          userId: command.playerIdentity.userId,
          deletedAt: null,
        },
        orderBy: {
          createdAt: 'asc',
        },
        select: {
          createdAt: true,
          points: true,
          user: {
            select: {
              id: true,
              username: true,
              avatar: {
                select: {
                  updatedAt: true,
                },
              },
            },
          },
          guest: {
            select: {
              id: true,
              username: true,
              createdAt: true,
            },
          },
        },
      });

      const player = this.partyReadModelMapper.collectPlayers(this.normalizePlayerScores(scores))[0];

      return player ? this.partyReadModelMapper.toPartyPlayer(player) : null;
    }

    const scores = await this.prisma.score.findMany({
      where: {
        partyId: command.partyId,
        guestId: command.playerIdentity.guestId,
        deletedAt: null,
      },
      orderBy: {
        createdAt: 'asc',
      },
      select: {
        createdAt: true,
        points: true,
        user: {
          select: {
            id: true,
            username: true,
            avatar: {
              select: {
                updatedAt: true,
              },
            },
          },
        },
        guest: {
          select: {
            id: true,
            username: true,
            createdAt: true,
          },
        },
      },
    });

    const player = this.partyReadModelMapper.collectPlayers(this.normalizePlayerScores(scores))[0];

    return player ? this.partyReadModelMapper.toPartyPlayer(player) : null;
  }

  async ensureAuthenticatedPlayer(command: EnsureAuthenticatedPlayerCommand): Promise<void> {
    const isHost = await this.prisma.party.findFirst({
      where: {
        id: command.partyId,
        hostId: command.userId,
        deletedAt: null,
      },
      select: {
        id: true,
      },
    });

    if (isHost) {
      return;
    }

    const existing = await this.prisma.score.findFirst({
      where: {
        partyId: command.partyId,
        userId: command.userId,
        deletedAt: null,
      },
      select: {
        id: true,
      },
    });

    if (existing) {
      return;
    }

    await this.prisma.score.create({
      data: {
        partyId: command.partyId,
        userId: command.userId,
      },
    });
  }

  async ensureGuestPlayer(command: EnsureGuestPlayerCommand): Promise<GuestPartyPlayerIdentity> {
    const guestId = command.guestId ?? this.guestIdentifier.parse(uuidv7());
    const existingGuest = await this.guestRepository.findById(guestId);
    const username = command.username.trim();
    const avatarSeed = command.avatarSeed?.trim() || undefined;

    if (!existingGuest) {
      await this.guestRepository.create({
        id: guestId,
        username,
        avatarSeed: avatarSeed ?? guestId,
      });
    } else {
      const nextUsername = username.length > 0 ? username : existingGuest.username;
      const nextAvatarSeed = avatarSeed ?? existingGuest.avatarSeed;

      if (nextUsername !== existingGuest.username || nextAvatarSeed !== existingGuest.avatarSeed) {
        await this.guestRepository.upsert({
          id: guestId,
          username: nextUsername,
          avatarSeed: nextAvatarSeed,
        });
      }
    }

    const existingScore = await this.prisma.score.findFirst({
      where: {
        partyId: command.partyId,
        guestId,
        deletedAt: null,
      },
      select: {
        id: true,
      },
    });

    if (!existingScore) {
      await this.prisma.score.create({
        data: {
          partyId: command.partyId,
          guestId,
        },
      });
    }

    return {
      kind: PartyPlayerKind.GUEST,
      guestId,
    };
  }

  async removePlayer(command: RemovePartyPlayerCommand): Promise<boolean> {
    return this.partyPlayerRemovalService.removePlayer(command);
  }

  private normalizePlayerScores<
    TScore extends {
      readonly createdAt: Date;
      readonly points?: number;
      readonly user: {
        readonly id: string;
        readonly username: string;
        readonly avatar: {
          readonly updatedAt: Date;
        } | null;
      } | null;
      readonly guest: {
        readonly id: string;
        readonly username: string;
        readonly createdAt?: Date;
      } | null;
    },
  >(scores: readonly TScore[]) {
    return scores.map((score) => ({
      ...score,
      user: score.user
        ? {
            ...score.user,
            id: this.userIdentifier.parse(score.user.id),
          }
        : null,
      guest: score.guest
        ? {
            ...score.guest,
            id: this.guestIdentifier.parse(score.guest.id),
          }
        : null,
    }));
  }
}
