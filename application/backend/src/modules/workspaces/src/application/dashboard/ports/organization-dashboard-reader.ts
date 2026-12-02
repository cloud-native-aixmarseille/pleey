import type { OrganizationId } from '@pleey/domain/organization';

export interface OrganizationDashboardStats {
  readonly totalGames: number;
  readonly totalParties: number;
  readonly activeParties: number;
  readonly totalMembers: number;
  readonly totalProjects: number;
}

export abstract class OrganizationDashboardReader {
  abstract getOrganizationDashboardStats(organizationId: OrganizationId): Promise<OrganizationDashboardStats>;
}
