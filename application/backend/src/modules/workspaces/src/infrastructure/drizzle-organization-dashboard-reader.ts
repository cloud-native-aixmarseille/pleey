import { Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import {
  DatabasePartyStatus,
  games,
  organizationMembers,
  organizations,
  parties,
  projects,
} from '@pleey/backend-database/schema';
import type { OrganizationId } from '@pleey/domain/organization';
import { and, count, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
  OrganizationDashboardReader,
  type OrganizationDashboardStats,
} from '../application/dashboard/ports/organization-dashboard-reader.js';

@Injectable()
export class DrizzleOrganizationDashboardReader extends OrganizationDashboardReader {
  constructor(@InjectDrizzle() private readonly database: Database) {
    super();
  }

  async getOrganizationDashboardStats(organizationId: OrganizationId): Promise<OrganizationDashboardStats> {
    const scope = and(eq(organizations.id, organizationId), isNull(organizations.deletedAt));
    const [[gameCount], [partyCount], [memberCount], [projectCount]] = await Promise.all([
      this.database
        .select({ total: count() })
        .from(games)
        .innerJoin(projects, eq(games.projectId, projects.id))
        .innerJoin(organizations, eq(projects.organizationId, organizations.id))
        .where(and(scope, isNull(games.deletedAt), isNull(projects.deletedAt))),
      this.database
        .select({
          total: count(),
          active:
            sql<number>`count(*) FILTER (WHERE ${inArray(parties.status, [DatabasePartyStatus.WAITING, DatabasePartyStatus.ACTIVE, DatabasePartyStatus.PAUSED])})`.mapWith(
              Number,
            ),
        })
        .from(parties)
        .innerJoin(games, eq(parties.gameId, games.id))
        .innerJoin(projects, eq(games.projectId, projects.id))
        .innerJoin(organizations, eq(projects.organizationId, organizations.id))
        .where(and(scope, isNull(parties.deletedAt), isNull(games.deletedAt), isNull(projects.deletedAt))),
      this.database
        .select({ total: count() })
        .from(organizationMembers)
        .innerJoin(organizations, eq(organizationMembers.organizationId, organizations.id))
        .where(and(scope, isNull(organizationMembers.deletedAt))),
      this.database
        .select({ total: count() })
        .from(projects)
        .innerJoin(organizations, eq(projects.organizationId, organizations.id))
        .where(and(scope, isNull(projects.deletedAt))),
    ]);
    return {
      totalGames: gameCount.total,
      totalParties: partyCount.total,
      activeParties: partyCount.active,
      totalMembers: memberCount.total,
      totalProjects: projectCount.total,
    };
  }
}
