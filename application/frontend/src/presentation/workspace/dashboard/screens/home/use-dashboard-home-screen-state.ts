import type { GameId } from '@pleey/domain/game';
import { useEffect, useMemo, useState } from 'react';
import type { DashboardHomeActionsFacade } from '../../../../../application/workspace/dashboard/facades/dashboard-home-actions.facade';
import type { DashboardWorkspaceGateway } from '../../../../../application/workspace/dashboard/facades/dashboard-workspace.facade';
import type { DashboardGameListQuery } from '../../../../../domains/game/management/entities/dashboard-game-list-query';
import type { Party } from '../../../../../domains/game/party/shared/entities/party';
import type { GameTypeDescriptor } from '../../../../../domains/game/types/shared/game-type-catalog';
import { usePresentationTranslation } from '../../../../shared/i18n/use-presentation-translation';
import { usePresentationFeedbackChannel } from '../../../../shared/ui/feedback/use-presentation-feedback-channel';
import type { AppIconName } from '../../../../shared/ui/icons/app-icon';
import { useCurrentParty } from '../../hooks/use-current-party';
import { useDashboardWorkspace } from '../../hooks/use-dashboard-workspace';
import { useGameListFilters } from '../../hooks/use-game-list-filters';
import { usePartySync } from '../../hooks/use-party-sync';
import { useProjectGames } from '../../hooks/use-project-games';
import { createEmptyDashboardGameForm, type DashboardGameFormValues } from './components/dashboard-game-form-values';
import { useDashboardHomeActions } from './use-dashboard-home-actions';
import { useDashboardHomePartyCreation } from './use-dashboard-home-party-creation';
import { useDashboardImport } from './use-dashboard-import';

type DashboardPartyGameTypeBadge = {
  readonly iconName: AppIconName;
  readonly label: string;
};

interface UseDashboardHomeScreenStateParams {
  readonly dashboardHomeActions: DashboardHomeActionsFacade;
  readonly dashboardWorkspace: DashboardWorkspaceGateway;
  readonly gameTypes: readonly GameTypeDescriptor[];
  readonly resolvePartyRoute: (party: Party) => string;
}

export function useDashboardHomeScreenState({
  dashboardHomeActions,
  dashboardWorkspace,
  gameTypes,
  resolvePartyRoute,
}: UseDashboardHomeScreenStateParams) {
  const { t } = usePresentationTranslation();
  const feedback = usePresentationFeedbackChannel();
  const workspace = useDashboardWorkspace({
    dashboardWorkspace,
  });

  const { filters, setSearch, setTypeFilter, setSortField, setSortDirection, setPage } = useGameListFilters();

  const gamesQuery = useMemo(() => {
    if (workspace.projectId === null) {
      return null;
    }

    return {
      projectId: workspace.projectId,
      ...filters,
    } satisfies DashboardGameListQuery;
  }, [filters, workspace.projectId]);

  const games = useProjectGames({
    query: gamesQuery,
    loadGames: (query) => dashboardWorkspace.loadProjectGameCatalog(query),
  });

  const currentParty = useCurrentParty({
    loadParties: () => dashboardWorkspace.loadUserParties(),
  });

  usePartySync({
    currentParty: currentParty.currentParty,
    upsertParty: currentParty.upsertParty,
  });

  const gameTypesByKey = useMemo(() => new Map(gameTypes.map((gt) => [gt.key, gt])), [gameTypes]);

  const partyGameTypeBadgesByGameId = useMemo(() => {
    const badgesByGameId = new Map<GameId, DashboardPartyGameTypeBadge>();

    for (const game of games.games) {
      const descriptor = gameTypesByKey.get(game.type);

      if (!descriptor) {
        continue;
      }

      badgesByGameId.set(game.gameId, {
        iconName: descriptor.iconKey as AppIconName,
        label: t(descriptor.titleKey),
      });
    }

    return badgesByGameId;
  }, [games.games, gameTypesByKey, t]);

  const resolvePartyGameTypeBadge = (gameId: GameId): DashboardPartyGameTypeBadge | null =>
    partyGameTypeBadgesByGameId.get(gameId) ?? null;

  const actions = useDashboardHomeActions({
    actionsFacade: dashboardHomeActions,
  });
  const [createGameForm, setCreateGameForm] = useState<DashboardGameFormValues>(() =>
    createEmptyDashboardGameForm(gameTypes),
  );
  const [createGameErrorMessage, setCreateGameErrorMessage] = useState<string | null>(null);
  const [isCreateGameDialogOpen, setIsCreateGameDialogOpen] = useState(false);
  const [isCreatingGame, setIsCreatingGame] = useState(false);

  const imports = useDashboardImport(dashboardHomeActions, workspace.projectId, gameTypes);

  const partyCreation = useDashboardHomePartyCreation({
    createParty: (gameId, options) => dashboardWorkspace.createParty(gameId, options),
    onPartyCreated: currentParty.upsertParty,
    resolvePartyRoute,
    reloadGames: games.reload,
  });

  useEffect(() => {
    setCreateGameForm((current) => {
      if (gameTypes.some((gameType) => gameType.key === current.type)) {
        return current;
      }

      return createEmptyDashboardGameForm(gameTypes);
    });
  }, [gameTypes]);

  const handleOpenCreateGameDialog = () => {
    setCreateGameForm(createEmptyDashboardGameForm(gameTypes));
    setCreateGameErrorMessage(null);
    setIsCreateGameDialogOpen(true);
  };

  const handleCloseCreateGameDialog = () => {
    setCreateGameErrorMessage(null);
    setIsCreateGameDialogOpen(false);
  };

  const handleCreateGameFormChange = (patch: Partial<DashboardGameFormValues>) => {
    setCreateGameForm((current) => ({ ...current, ...patch }));
  };

  const handleCreateGame = async () => {
    if (workspace.projectId === null || createGameForm.type === null || createGameForm.title.trim().length === 0) {
      return;
    }

    setCreateGameErrorMessage(null);
    setIsCreatingGame(true);

    try {
      await actions.handleCreateGame({
        description: createGameForm.description.trim() || null,
        projectId: workspace.projectId,
        title: createGameForm.title.trim(),
        type: createGameForm.type,
      });
      games.reload();
      feedback.notify('success', t('dashboard.games.create.success'), {
        id: 'dashboard-game-create-success-toast',
      });
      setIsCreateGameDialogOpen(false);
    } catch (createGameError) {
      setCreateGameErrorMessage(
        createGameError instanceof Error ? createGameError.message : 'dashboard.games.create.error',
      );
    } finally {
      setIsCreatingGame(false);
    }
  };

  return {
    createGameForm,
    createGameErrorMessage,
    filters,
    gameTypesByKey,
    handleCloseCreateGameDialog,
    handleCreateGame,
    handleCreateGameFormChange,
    ...imports,
    games: games.games,
    gamesErrorMessage: games.errorMessage,
    handleCreateParty: partyCreation.handleCreateParty,
    handleOpenCreateGameDialog,
    handleManageGame: actions.handleManageGame,
    handleManageOrganizations: actions.handleManageOrganizations,
    handleManageProjects: actions.handleManageProjects,
    handleOrganizationChange: workspace.handleOrganizationChange,
    handleOrganizationSearchChange: workspace.handleOrganizationSearchChange,
    handleLoadMoreOrganizations: workspace.handleLoadMoreOrganizations,
    handleProjectChange: workspace.handleProjectChange,
    handleProjectSearchChange: workspace.handleProjectSearchChange,
    handleLoadMoreProjects: workspace.handleLoadMoreProjects,
    creatingPartyGameId: partyCreation.creatingPartyGameId,
    isGamesLoading: games.isLoading,
    isOrganizationsLoading: workspace.isOrganizationsLoading,
    isLoadingMoreOrganizations: workspace.isLoadingMoreOrganizations,
    currentParty: currentParty.currentParty,
    isCurrentPartyLoading: currentParty.isLoading,
    isCreateGameDialogOpen,
    isCreatingGame,
    isWorkspaceLoading: workspace.isWorkspaceLoading,
    isLoadingMoreProjects: workspace.isLoadingMoreProjects,
    organizationDashboard: workspace.organizationDashboard,
    organizationId: workspace.organizationId,
    hasMoreOrganizations: workspace.hasMoreOrganizations,
    organizations: workspace.organizations,
    overallCount: games.overallCount,
    currentPartyErrorMessage: currentParty.errorMessage,
    partyActionErrorMessage: partyCreation.partyActionErrorMessage,
    projectId: workspace.projectId,
    hasMoreProjects: workspace.hasMoreProjects,
    projects: workspace.projects,
    resolvePartyGameTypeBadge,
    selectedOrganization: workspace.selectedOrganization,
    selectedProject: workspace.selectedProject,
    setPage,
    setSearch,
    setSortDirection,
    setSortField,
    setTypeFilter,
    totalCount: games.totalCount,
    totalPages: games.totalPages,
    workspaceErrorMessage: workspace.errorMessage,
  };
}
