import { describe, expect, it, vi } from 'vitest';
import { DashboardHomeScreenFixtureFactory } from '../../../../test-utils/fixtures/dashboard-home-screen-fixture-factory';
import { GameIdentifierMockFactory } from '../../../../test-utils/mocks/game-identifier-mock-factory';
import { OrganizationIdentifierMockFactory } from '../../../../test-utils/mocks/organization-identifier-mock-factory';
import { PartyIdentifierMockFactory } from '../../../../test-utils/mocks/party-identifier-mock-factory';
import { ProjectIdentifierMockFactory } from '../../../../test-utils/mocks/project-identifier-mock-factory';
import { WorkspaceSelectionPortMockFactory } from '../../../../test-utils/mocks/workspace-selection-port-mock-factory';
import { PartyPinIdentifier } from '../../../game/party/shared/services/identifiers/party-pin-identifier';
import { DashboardWorkspaceFacade } from './dashboard-workspace.facade';

const partyIdentifier = new PartyIdentifierMockFactory().create();
const partyPinIdentifier = new PartyPinIdentifier();
const gameIdentifier = new GameIdentifierMockFactory().create();
const organizationIdentifier = new OrganizationIdentifierMockFactory().create();
const projectIdentifier = new ProjectIdentifierMockFactory().create();

function createPaginatedResult<TItem>(items: readonly TItem[]) {
  return {
    items,
    totalCount: items.length,
    overallCount: items.length,
    page: 1,
    pageSize: 25,
    totalPages: 1,
  };
}

describe('DashboardWorkspaceFacade', () => {
  const dashboardHomeScreenFixtureFactory = new DashboardHomeScreenFixtureFactory();
  const workspaceSelectionPortMockFactory = new WorkspaceSelectionPortMockFactory();

  it('delegates project game loading to the use case', async () => {
    // Arrange
    const listProjectGamesUseCase = {
      execute: vi.fn().mockResolvedValue(dashboardHomeScreenFixtureFactory.createDashboardGamesPage()),
    };
    const facade = new DashboardWorkspaceFacade(
      listProjectGamesUseCase as never,
      { execute: vi.fn() } as never,
      { execute: vi.fn() } as never,
      { execute: vi.fn() } as never,
      { execute: vi.fn() } as never,
      { execute: vi.fn() } as never,
      workspaceSelectionPortMockFactory.create(),
    );

    // Act
    await facade.loadProjectGameCatalog({
      projectId: projectIdentifier.parse(8),
      search: '',
      typeFilter: [],
      sortField: 'createdAt',
      sortDirection: 'desc',
      page: 1,
      pageSize: 9,
    });

    // Assert
    expect(listProjectGamesUseCase.execute).toHaveBeenCalledWith({
      projectId: projectIdentifier.parse(8),
      search: '',
      typeFilter: [],
      sortField: 'createdAt',
      sortDirection: 'desc',
      page: 1,
      pageSize: 9,
    });
  });

  it('delegates user party loading to the use case', async () => {
    // Arrange
    const listPartiesUseCase = {
      execute: vi.fn().mockResolvedValue([]),
    };
    const facade = new DashboardWorkspaceFacade(
      { execute: vi.fn() } as never,
      listPartiesUseCase as never,
      { execute: vi.fn() } as never,
      { execute: vi.fn() } as never,
      { execute: vi.fn() } as never,
      { execute: vi.fn() } as never,
      workspaceSelectionPortMockFactory.create(),
    );

    // Act
    await facade.loadUserParties();

    // Assert
    expect(listPartiesUseCase.execute).toHaveBeenCalledWith();
  });

  it('delegates party creation to the use case', async () => {
    // Arrange
    const createPartyUseCase = {
      execute: vi.fn().mockResolvedValue({
        partyId: partyIdentifier.parse(44),
        gameId: gameIdentifier.parse(18),
        pin: partyPinIdentifier.parse('123456'),
        status: 'WAITING',
        role: 'HOST',
        createdAt: '2026-03-12T00:00:00.000Z',
      }),
    };
    const facade = new DashboardWorkspaceFacade(
      { execute: vi.fn() } as never,
      { execute: vi.fn() } as never,
      createPartyUseCase as never,
      { execute: vi.fn() } as never,
      { execute: vi.fn() } as never,
      { execute: vi.fn() } as never,
      workspaceSelectionPortMockFactory.create(),
    );

    // Act
    await facade.createParty(gameIdentifier.parse(18), { themeIdOverride: 'solar-grid' });

    // Assert
    expect(createPartyUseCase.execute).toHaveBeenCalledWith({
      gameId: gameIdentifier.parse(18),
      themeIdOverride: 'solar-grid',
    });
  });

  it('restores the persisted organization when it is still available', async () => {
    // Arrange
    const organization = dashboardHomeScreenFixtureFactory.createOrganization({
      id: organizationIdentifier.parse(7),
    });
    const listMyOrganizationsUseCase = {
      execute: vi.fn().mockResolvedValue(createPaginatedResult([organization])),
    };
    const workspaceSelection = workspaceSelectionPortMockFactory.create(undefined, {
      organizationId: organizationIdentifier.parse(7),
      projectId: null,
    });
    const facade = new DashboardWorkspaceFacade(
      { execute: vi.fn() } as never,
      { execute: vi.fn() } as never,
      { execute: vi.fn() } as never,
      listMyOrganizationsUseCase as never,
      { execute: vi.fn() } as never,
      { execute: vi.fn() } as never,
      workspaceSelection,
    );

    // Act + Assert
    await expect(facade.restoreOrganizationSelection()).resolves.toEqual({
      organizationsPage: createPaginatedResult([organization]),
      organizationId: organizationIdentifier.parse(7),
    });
    expect(workspaceSelection.setOrganizationId).toHaveBeenCalledWith(organizationIdentifier.parse(7));
  });

  it('falls back to the first organization when the persisted one is missing', async () => {
    // Arrange
    const firstOrganization = dashboardHomeScreenFixtureFactory.createOrganization({
      id: organizationIdentifier.parse(3),
    });
    const secondOrganization = dashboardHomeScreenFixtureFactory.createOrganization({
      id: organizationIdentifier.parse(7),
    });
    const listMyOrganizationsUseCase = {
      execute: vi.fn().mockResolvedValue(createPaginatedResult([firstOrganization, secondOrganization])),
    };
    const workspaceSelection = workspaceSelectionPortMockFactory.create(undefined, {
      organizationId: organizationIdentifier.parse(99),
      projectId: projectIdentifier.parse(11),
    });
    const facade = new DashboardWorkspaceFacade(
      { execute: vi.fn() } as never,
      { execute: vi.fn() } as never,
      { execute: vi.fn() } as never,
      listMyOrganizationsUseCase as never,
      { execute: vi.fn() } as never,
      { execute: vi.fn() } as never,
      workspaceSelection,
    );

    // Act + Assert
    await expect(facade.restoreOrganizationSelection()).resolves.toEqual({
      organizationsPage: createPaginatedResult([firstOrganization, secondOrganization]),
      organizationId: organizationIdentifier.parse(3),
    });
    expect(workspaceSelection.setOrganizationId).toHaveBeenCalledWith(organizationIdentifier.parse(3));
    expect(workspaceSelection.setProjectId).toHaveBeenCalledWith(null);
  });

  it('restores the persisted project for the selected organization', async () => {
    // Arrange
    const organizationDashboard = dashboardHomeScreenFixtureFactory.createOrganizationDashboard();
    const firstProject = dashboardHomeScreenFixtureFactory.createProject({
      id: projectIdentifier.parse(8),
    });
    const secondProject = dashboardHomeScreenFixtureFactory.createProject({
      id: projectIdentifier.parse(13),
    });
    const getOrganizationDashboardUseCase = {
      execute: vi.fn().mockResolvedValue(organizationDashboard),
    };
    const listOrganizationProjectsUseCase = {
      execute: vi.fn().mockResolvedValue(createPaginatedResult([firstProject, secondProject])),
    };
    const workspaceSelection = workspaceSelectionPortMockFactory.create(undefined, {
      organizationId: organizationIdentifier.parse(2),
      projectId: projectIdentifier.parse(13),
    });
    const facade = new DashboardWorkspaceFacade(
      { execute: vi.fn() } as never,
      { execute: vi.fn() } as never,
      { execute: vi.fn() } as never,
      { execute: vi.fn() } as never,
      getOrganizationDashboardUseCase as never,
      listOrganizationProjectsUseCase as never,
      workspaceSelection,
    );

    // Act + Assert
    await expect(
      facade.loadOrganizationWorkspaceState({ organizationId: organizationIdentifier.parse(2) }),
    ).resolves.toEqual({
      organizationDashboard,
      projectsPage: createPaginatedResult([firstProject, secondProject]),
      projectId: projectIdentifier.parse(13),
    });
    expect(workspaceSelection.setProjectId).toHaveBeenCalledWith(projectIdentifier.parse(13));
  });

  it('clears the project selection when no organization is selected', async () => {
    // Arrange
    const workspaceSelection = workspaceSelectionPortMockFactory.create();
    const facade = new DashboardWorkspaceFacade(
      { execute: vi.fn() } as never,
      { execute: vi.fn() } as never,
      { execute: vi.fn() } as never,
      { execute: vi.fn() } as never,
      { execute: vi.fn() } as never,
      { execute: vi.fn() } as never,
      workspaceSelection,
    );

    // Act + Assert
    await expect(facade.loadOrganizationWorkspaceState({ organizationId: null })).resolves.toEqual({
      organizationDashboard: null,
      projectsPage: {
        items: [],
        totalCount: 0,
        overallCount: 0,
        page: 1,
        pageSize: 25,
        totalPages: 1,
      },
      projectId: null,
    });
    expect(workspaceSelection.setProjectId).toHaveBeenCalledWith(null);
  });
});
