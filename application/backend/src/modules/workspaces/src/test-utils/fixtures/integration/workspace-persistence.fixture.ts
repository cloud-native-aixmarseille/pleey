import { DatabasePartySettingsMapper } from '@pleey/backend-database/mapping';
import type { Database } from '@pleey/backend-database/runtime';
import { NativeDatabaseFixture } from '@pleey/backend-database/testing';
import { PaginationQueryNormalizer } from '@pleey/backend-primitives/pagination';
import { ThemeIdentifier } from '@pleey/backend-themes/api';
import { DeleteProjectUseCase } from '../../../application/projects/use-cases/delete-project-use-case.js';
import { OrganizationIdentifier } from '../../../application/shared/services/identifiers/organization-identifier.js';
import { OrganizationMemberIdentifier } from '../../../application/shared/services/identifiers/organization-member-identifier.js';
import { ProjectIdentifier } from '../../../application/shared/services/identifiers/project-identifier.js';
import { DrizzleWorkspaceGameManagementAdapter } from '../../../infrastructure/drizzle-workspace-game-management.adapter.js';
import { DrizzleOrganizationMemberRepository } from '../../../infrastructure/organizations/repositories/drizzle-organization-member-repository.js';
import { DrizzleOrganizationRepository } from '../../../infrastructure/organizations/repositories/drizzle-organization-repository.js';
import { DrizzleProjectRepository } from '../../../infrastructure/projects/repositories/drizzle-project-repository.js';
import { createWorkspacePermissionServices } from '../workspace-permission-fixture-factory.js';

export class WorkspacePersistenceFixture {
  readonly organizations: DrizzleOrganizationRepository;
  readonly members: DrizzleOrganizationMemberRepository;
  readonly projects: DrizzleProjectRepository;
  readonly removeProject: DeleteProjectUseCase;

  private constructor(
    private readonly native: NativeDatabaseFixture,
    readonly database: Database,
  ) {
    const identifiers = new OrganizationIdentifier();
    const settings = new DatabasePartySettingsMapper();
    const themes = new ThemeIdentifier();
    const pagination = new PaginationQueryNormalizer();
    this.organizations = new DrizzleOrganizationRepository(database, identifiers, settings, themes);
    this.members = new DrizzleOrganizationMemberRepository(
      database,
      identifiers,
      new OrganizationMemberIdentifier(),
      pagination,
    );
    this.projects = new DrizzleProjectRepository(
      database,
      identifiers,
      new ProjectIdentifier(),
      pagination,
      settings,
      themes,
    );
    this.removeProject = new DeleteProjectUseCase(
      createWorkspacePermissionServices(this.members, this.organizations).projectPermissions,
      new DrizzleWorkspaceGameManagementAdapter(database, identifiers, this.projects, this.members),
    );
  }

  static async open(serverUrl?: string): Promise<WorkspacePersistenceFixture> {
    const native = new NativeDatabaseFixture();
    return new WorkspacePersistenceFixture(native, await native.open(serverUrl));
  }

  close(): Promise<void> {
    return this.native.close();
  }
}
