import { GameType, type GameTypeId } from '@pleey/domain/game';
import { inject, injectable } from 'inversify';
import type { DashboardGameListItem } from '../../../../domains/game/management/entities/dashboard-game-list-item';
import type { ProjectId } from '../../../../domains/project/entities/project';
import { ImportRecoveryService } from '../../../game/imports/import-recovery.service';
import {
  DEFAULT_PLAYABLE_CONTENT_IMPORT_EXAMPLE_FORMATS,
  type PlayableContentImportExampleProvider,
} from '../../../game/types/shared/ports/playable-content-import-example-provider.port';
import { GameTypeRegistry } from '../../../game/types/shared/services/game-type-registry';
import { PlayableContentImportAcceptedTypesResolver } from '../../../game/types/shared/services/playable-content-import-accepted-types-resolver';

interface DashboardCreateGameCommand {
  readonly description: string | null;
  readonly projectId: ProjectId;
  readonly title: string;
  readonly type: GameType;
}

@injectable()
export class DashboardHomeActionsFacade {
  constructor(
    @inject(GameTypeRegistry)
    private readonly gameTypeRegistry: GameTypeRegistry,
    @inject(PlayableContentImportAcceptedTypesResolver)
    private readonly playableContentImportAcceptedTypesResolver: PlayableContentImportAcceptedTypesResolver,
    @inject(ImportRecoveryService) readonly imports: ImportRecoveryService,
  ) {}

  resolveManageGameRoute(game: Pick<DashboardGameListItem, 'type' | 'gameTypeId'>): string | null {
    return this.gameTypeRegistry.resolveManagementRoute(game);
  }

  resolveOrganizationsRoute(): string {
    return '/workspace/organizations';
  }

  resolveProjectsRoute(): string {
    return '/workspace/organizations#projects';
  }

  async createGame(command: DashboardCreateGameCommand): Promise<string | null> {
    const gameTypeId: GameTypeId = await this.gameTypeRegistry.createGame(command.type, command.projectId, {
      title: command.title,
      description: command.description,
    });

    return this.gameTypeRegistry.resolveManagementRouteByType(command.type, gameTypeId);
  }

  getImportExampleProvider(type: GameType): PlayableContentImportExampleProvider {
    return this.gameTypeRegistry.getImportExampleProvider(type);
  }

  resolveImportAcceptedFileTypes(type: GameType | null): string {
    const formats =
      type === null
        ? DEFAULT_PLAYABLE_CONTENT_IMPORT_EXAMPLE_FORMATS
        : this.getImportExampleProvider(type).listFormats();

    return this.playableContentImportAcceptedTypesResolver.resolve(formats);
  }
}
