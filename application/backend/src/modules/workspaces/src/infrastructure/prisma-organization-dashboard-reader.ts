import { Injectable } from '@nestjs/common';
import { PrismaService } from '@pleey/backend-database/runtime';
import type { OrganizationId } from '@pleey/domain/organization';
import { PartyStatus } from '@pleey/domain/party';
import {
  OrganizationDashboardReader,
  type OrganizationDashboardStats,
} from '../application/dashboard/ports/organization-dashboard-reader.js';

const ACTIVE_PARTY_STATUSES = [PartyStatus.WAITING, PartyStatus.ACTIVE, PartyStatus.PAUSED];

@Injectable()
export class PrismaOrganizationDashboardReader extends OrganizationDashboardReader {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async getOrganizationDashboardStats(organizationId: OrganizationId): Promise<OrganizationDashboardStats> {
    const [totalGames, totalParties, activeParties, totalMembers, totalProjects] = await Promise.all([
      this.prisma.game.count({
        where: {
          deletedAt: null,
          project: {
            organizationId,
            deletedAt: null,
            organization: {
              deletedAt: null,
            },
          },
        },
      }),
      this.prisma.party.count({
        where: {
          deletedAt: null,
          game: {
            deletedAt: null,
            project: {
              organizationId,
              deletedAt: null,
              organization: {
                deletedAt: null,
              },
            },
          },
        },
      }),
      this.prisma.party.count({
        where: {
          deletedAt: null,
          status: {
            in: ACTIVE_PARTY_STATUSES,
          },
          game: {
            deletedAt: null,
            project: {
              organizationId,
              deletedAt: null,
              organization: {
                deletedAt: null,
              },
            },
          },
        },
      }),
      this.prisma.organizationMember.count({
        where: {
          organizationId,
          deletedAt: null,
          organization: {
            deletedAt: null,
          },
        },
      }),
      this.prisma.project.count({
        where: {
          organizationId,
          deletedAt: null,
          organization: {
            deletedAt: null,
          },
        },
      }),
    ]);

    return {
      totalGames,
      totalParties,
      activeParties,
      totalMembers,
      totalProjects,
    };
  }
}
