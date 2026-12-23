import type { Database } from '@pleey/backend-database/runtime';
import { NativeDatabaseFixture } from '@pleey/backend-database/testing';
import { DrizzleProjectGames } from '@pleey/backend-games/persistence';
import { AccountAccessPolicy } from '@pleey/backend-identity/contracts';
import { PaginationQueryNormalizer } from '@pleey/backend-primitives/pagination';
import { ThemeIdentifier } from '@pleey/backend-themes/api';
import {
  DefaultWorkspaceService,
  DeleteProjectUseCase,
  OrganizationIdentifier,
  OrganizationMemberIdentifier,
  ProjectIdentifier,
} from '@pleey/backend-workspaces/application';
import { DefaultWorkspacePolicy } from '@pleey/backend-workspaces/domain';
import {
  DrizzleDefaultWorkspacePersistence,
  DrizzleOrganizationMemberRepository,
  DrizzleOrganizationRepository,
  DrizzleProjectRepository,
  DrizzleWorkspaceGameManagementAdapter,
} from '@pleey/backend-workspaces/infrastructure';
import { createWorkspacePermissionServices } from '@pleey/backend-workspaces/testing';
import { PartySettingsPolicy } from '@pleey/domain/party';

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
    const settings = new PartySettingsPolicy();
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
      new DrizzleWorkspaceGameManagementAdapter(
        database,
        identifiers,
        this.projects,
        this.members,
        new DrizzleProjectGames(),
      ),
    );
  }

  static async open(serverUrl?: string): Promise<WorkspacePersistenceFixture> {
    const native = new NativeDatabaseFixture();
    return new WorkspacePersistenceFixture(native, await native.open(serverUrl));
  }

  defaultWorkspaceService(database: Database = this.database): DefaultWorkspaceService {
    return new DefaultWorkspaceService(
      new DrizzleDefaultWorkspacePersistence(database, new AccountAccessPolicy()),
      new DefaultWorkspacePolicy(),
    );
  }

  close(): Promise<void> {
    return this.native.close();
  }
}
