import { Inject, Injectable } from '@nestjs/common';
import { ProjectAccessService } from '@pleey/backend-workspaces/api';
import type { GameId } from '@pleey/domain/game';
import { type UserId } from '@pleey/domain/identity';
import { GameValidationFailedError } from '../../../domain/errors/game-validation-failed.error.js';
import { type GamePermissions } from '../../../domain/management/value-objects/game-permissions.js';
import { GameTypeParser } from '../../types/shared/services/game-type-parser.js';
import { GameCatalogPort, type ListProjectGamesQuery, type ProjectGameListPage } from '../ports/game-catalog.port.js';
import { type GamePermissionsReader, GamePermissionsReaderProvider } from '../ports/game-permissions-reader.js';

@Injectable()
export class ListProjectGamesUseCase {
  constructor(
    @Inject(GameCatalogPort)
    private readonly gameManagementCatalog: GameCatalogPort,
    private readonly projectAccess: ProjectAccessService,
    @Inject(GamePermissionsReaderProvider) private readonly gamePermissionResolver: GamePermissionsReader,
    private readonly gameTypeParser: GameTypeParser,
  ) {}

  async execute(input: ListProjectGamesQuery, userId: UserId): Promise<ProjectGameListPage> {
    await this.projectAccess.assertCanManageProject(input.projectId, userId);

    const page = await this.gameManagementCatalog.listProjectGames({
      projectId: input.projectId,
      search: input.search,
      types: this.normalizeTypes(input.types),
      sortField: input.sortField ?? 'createdAt',
      sortDirection: input.sortDirection ?? 'desc',
      page: input.page,
      pageSize: input.pageSize,
    });
    const permissionsByGameId = await this.gamePermissionResolver.resolveGamePermissions({
      items: page.items,
      hostUserId: userId,
    });

    return {
      ...page,
      items: page.items.map((item) => ({
        ...item,
        permissions: this.requireResolvedPermissions(item.gameId, permissionsByGameId.get(item.gameId)),
      })),
    };
  }

  private requireResolvedPermissions(gameId: GameId, permissions: GamePermissions | undefined): GamePermissions {
    if (!permissions?.createParty || !permissions.launchReadiness) {
      const missingRequirements: string[] = [];

      if (!permissions?.createParty) {
        missingRequirements.push('createParty');
      }

      if (!permissions?.launchReadiness) {
        missingRequirements.push('launchReadiness');
      }

      throw new GameValidationFailedError({
        gameId,
        missingRequirements,
      });
    }

    return permissions;
  }

  private normalizeTypes(types: readonly string[] | undefined): readonly string[] | undefined {
    if (!types || types.length === 0) {
      return undefined;
    }

    const normalized = types
      .map((type) => this.gameTypeParser.parseOrNull(type))
      .filter((type) => type !== null)
      .filter((type) => type.length > 0);

    return normalized.length > 0 ? normalized : undefined;
  }
}
