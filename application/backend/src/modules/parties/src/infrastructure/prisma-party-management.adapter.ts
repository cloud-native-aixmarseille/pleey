import { Injectable } from '@nestjs/common';
import { Prisma } from '@pleey/backend-database/client';
import { PrismaPartySettingsMapper } from '@pleey/backend-database/mapping';
import { PrismaService } from '@pleey/backend-database/runtime';
import { GameIdentifier } from '@pleey/backend-games/api';
import { UserIdentifier } from '@pleey/backend-identity/api';
import { PaginationQueryNormalizer } from '@pleey/backend-primitives/pagination';
import { ThemeIdentifier } from '@pleey/backend-themes/api';
import { OrganizationIdentifier, ProjectIdentifier } from '@pleey/backend-workspaces/api';
import type { GameId } from '@pleey/domain/game';
import { type UserId } from '@pleey/domain/identity';
import type { PaginatedResult } from '@pleey/domain/pagination';
import { PartyRole } from '@pleey/domain/party';
import {
  type ActivePartyGameConflict,
  type ActivePartyHostConflict,
  type CreatePartyCommand,
  type ListPartiesQuery,
  type ManagedGameContext,
  PartyManagementPort,
} from '../application/shared/ports/party-management.port.js';
import { PartyIdentifier } from '../application/shared/services/identifiers/party-identifier.js';
import { PartyPinIdentifier } from '../application/shared/services/identifiers/party-pin-identifier.js';
import { PinAlreadyInUseError } from '../domain/errors/pin-already-in-use.error.js';
import type { PartySummary } from '../domain/shared/entities/party-summary.js';
import { PrismaPartyReadModelMapper } from './services/prisma-party-read-model-mapper.js';

const ACTIVE_PARTY_STATUSES = ['waiting', 'active', 'paused'];

@Injectable()
export class PrismaPartyManagementAdapter extends PartyManagementPort {
  constructor(
    private readonly prisma: PrismaService,
    private readonly partyIdentifier: PartyIdentifier,
    private readonly partyPinIdentifier: PartyPinIdentifier,
    private readonly gameIdentifier: GameIdentifier,
    private readonly partyReadModelMapper: PrismaPartyReadModelMapper,
    private readonly userIdentifier: UserIdentifier,
    private readonly organizationIdentifier: OrganizationIdentifier,
    private readonly projectIdentifier: ProjectIdentifier,
    private readonly paginationQueryNormalizer: PaginationQueryNormalizer,
    private readonly partySettingsMapper: PrismaPartySettingsMapper,
    private readonly themeIdentifier: ThemeIdentifier,
  ) {
    super();
  }

  async findManagedGame(gameId: GameId): Promise<ManagedGameContext | null> {
    const game = await this.prisma.game.findFirst({
      where: {
        id: gameId,
        deletedAt: null,
        project: {
          deletedAt: null,
          organization: {
            deletedAt: null,
          },
        },
      },
      select: {
        id: true,
        projectId: true,
        project: {
          select: {
            defaultPartySettings: true,
            defaultThemeId: true,
            organizationId: true,
            organization: {
              select: {
                defaultPartySettings: true,
                defaultThemeId: true,
              },
            },
          },
        },
      },
    });

    if (!game) {
      return null;
    }

    return {
      gameId: this.gameIdentifier.parse(game.id),
      projectId: this.projectIdentifier.parse(game.projectId),
      organizationId: this.organizationIdentifier.parse(game.project.organizationId),
      projectDefaultThemeId: this.themeIdentifier.parse(game.project.defaultThemeId),
      organizationDefaultThemeId: this.themeIdentifier.parse(game.project.organization.defaultThemeId),
      projectDefaultSettings: this.partySettingsMapper.toOptionalPartySettings(game.project.defaultPartySettings),
      organizationDefaultSettings: this.partySettingsMapper.toOptionalPartySettings(
        game.project.organization.defaultPartySettings,
      ),
    };
  }

  async findActivePartyByGameId(gameId: GameId): Promise<ActivePartyGameConflict | null> {
    const party = await this.prisma.party.findFirst({
      where: {
        gameId,
        deletedAt: null,
        status: {
          in: ACTIVE_PARTY_STATUSES,
        },
        game: {
          deletedAt: null,
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
      select: {
        id: true,
        hostId: true,
      },
    });

    if (!party) {
      return null;
    }

    return {
      partyId: this.partyIdentifier.parse(party.id),
      hostUserId: this.userIdentifier.parse(party.hostId),
    };
  }

  async findActivePartiesByHostId(hostUserId: UserId): Promise<readonly ActivePartyHostConflict[]> {
    const parties = await this.prisma.party.findMany({
      where: {
        hostId: hostUserId,
        deletedAt: null,
        status: {
          in: ACTIVE_PARTY_STATUSES,
        },
        game: {
          deletedAt: null,
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
      select: {
        id: true,
        gameId: true,
      },
    });

    return parties.map((party) => ({
      partyId: this.partyIdentifier.parse(party.id),
      gameId: this.gameIdentifier.parse(party.gameId),
    }));
  }

  async createParty(command: CreatePartyCommand): Promise<PartySummary> {
    try {
      const party = await this.prisma.party.create({
        data: {
          gameId: command.gameId,
          hostId: command.hostUserId,
          pin: command.pin,
          passwordHash: command.privatePartyPasswordHash,
          settings: this.partySettingsMapper.toPersistedPartySettings(command.settings),
          themeDocument: command.themeDocument as unknown as Prisma.InputJsonValue,
          status: 'waiting',
        },
      });

      return {
        partyId: this.partyIdentifier.parse(party.id),
        gameId: this.gameIdentifier.parse(party.gameId),
        pin: this.partyPinIdentifier.parse(party.pin),
        status: this.partyReadModelMapper.toPartyStatus(party.status, {
          unknownStatus: 'validation-error',
        }),
        role: PartyRole.HOST,
        createdAt: party.createdAt,
      };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const target = error.meta?.target;
        const targets = Array.isArray(target) ? target : [target].filter(Boolean);

        if (targets.some((value) => String(value).includes('pin'))) {
          throw new PinAlreadyInUseError({
            gameId: command.gameId,
            hostUserId: command.hostUserId,
            pin: command.pin,
          });
        }
      }

      throw error;
    }
  }

  async listUserParties(query: ListPartiesQuery): Promise<PaginatedResult<PartySummary>> {
    const pagination = this.paginationQueryNormalizer.normalizeQuery(query);
    const where = {
      deletedAt: null,
      game: {
        deletedAt: null,
        project: {
          deletedAt: null,
          organization: {
            deletedAt: null,
          },
        },
      },
      OR: [
        {
          hostId: query.userId,
        },
        {
          scores: {
            some: {
              userId: query.userId,
              deletedAt: null,
            },
          },
        },
      ],
    } satisfies Prisma.PartyWhereInput;

    const [totalCount, parties] = await this.prisma.$transaction(
      [
        this.prisma.party.count({ where }),
        this.prisma.party.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          include: {
            scores: {
              where: {
                userId: query.userId,
                deletedAt: null,
              },
              select: {
                id: true,
              },
              take: 1,
            },
          },
          skip: pagination.skip,
          take: pagination.pageSize,
        }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );

    return this.paginationQueryNormalizer.toPaginatedResult(
      pagination,
      parties.map((party) => ({
        partyId: this.partyIdentifier.parse(party.id),
        gameId: this.gameIdentifier.parse(party.gameId),
        pin: this.partyPinIdentifier.parse(party.pin),
        status: this.partyReadModelMapper.toPartyStatus(party.status, {
          unknownStatus: 'validation-error',
        }),
        role: party.hostId === query.userId || party.scores.length === 0 ? PartyRole.HOST : PartyRole.PLAYER,
        createdAt: party.createdAt,
      })),
      totalCount,
    );
  }
}
