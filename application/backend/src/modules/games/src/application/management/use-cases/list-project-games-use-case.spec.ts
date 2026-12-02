import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { ProjectAccessService } from '@pleey/backend-workspaces/application';
import { ProjectErrorCode, ProjectNotFoundError } from '@pleey/backend-workspaces/domain';
import { createWorkspacePermissionServices } from '@pleey/backend-workspaces/testing';
import { describe, expect, it, vi } from 'vitest';
import { GameErrorCode } from '../../../domain/enums/game-error-code.enum.js';
import {
  CreatePartyDisabledReason,
  LaunchReadinessDisabledReason,
} from '../../../domain/management/value-objects/game-permissions.js';
import { GameTypeParser } from '../../types/shared/services/game-type-parser.js';
import type { GamePermissionsReader } from '../ports/game-permissions-reader.js';
import { ListProjectGamesUseCase } from './list-project-games-use-case.js';

const gameTypeParser = new GameTypeParser();
const projectId = backendTestIdentifiers.project(8);
const organizationId = backendTestIdentifiers.organization(3);
const hostUserId = backendTestIdentifiers.user(22);
const gameId = backendTestIdentifiers.game(11);
const gameTypeId = backendTestIdentifiers.game(101);

describe('ListProjectGamesUseCase', () => {
  it('throws PROJECT_NOT_FOUND when the project does not exist', async () => {
    // Arrange
    const useCase = new ListProjectGamesUseCase(
      { listProjectGames: vi.fn() } as never,
      new ProjectAccessService(
        { findById: vi.fn().mockResolvedValue(null) } as never,
        createWorkspacePermissionServices({ findByOrganizationAndUser: vi.fn() } as never).membershipAccess,
      ),
      { resolveGamePermissions: vi.fn(), assertCanCreateParty: vi.fn() } as never,
      gameTypeParser,
    );

    const execution = useCase.execute({ projectId }, hostUserId);

    // Act + Assert
    await expect(execution).rejects.toMatchObject({
      constructor: ProjectNotFoundError,
      code: ProjectErrorCode.PROJECT_NOT_FOUND,
      context: {
        projectId,
      },
    });
  });

  it('throws NOT_A_MEMBER when the user is outside the organization', async () => {
    // Arrange
    const useCase = new ListProjectGamesUseCase(
      { listProjectGames: vi.fn() } as never,
      new ProjectAccessService(
        {
          findById: vi.fn().mockResolvedValue({
            id: projectId,
            organizationId,
          }),
        } as never,
        createWorkspacePermissionServices({ findByOrganizationAndUser: vi.fn().mockResolvedValue(null) } as never)
          .membershipAccess,
      ),
      { resolveGamePermissions: vi.fn(), assertCanCreateParty: vi.fn() } as never,
      gameTypeParser,
    );

    // Act + Assert
    await expect(useCase.execute({ projectId }, hostUserId)).rejects.toMatchObject({
      code: ProjectErrorCode.PROJECT_NOT_FOUND,
      context: {
        organizationId,
        projectId,
        userId: hostUserId,
      },
    });
  });

  it('normalizes the request before delegating to the management catalog', async () => {
    // Arrange
    const gameManagementCatalog = {
      listProjectGames: vi.fn().mockResolvedValue({
        items: [
          {
            gameId,
            type: 'quiz',
            title: 'Quiz A',
            description: null,
            createdAt: new Date('2026-03-12T00:00:00.000Z'),
            gameTypeId,
            stageCount: 6,
          },
        ],
        totalCount: 14,
        overallCount: 18,
        page: 2,
        pageSize: 9,
        totalPages: 2,
      }),
    };
    const gamePermissionResolver = {
      resolveGamePermissions: vi.fn().mockResolvedValue(
        new Map([
          [
            gameId,
            {
              createParty: {
                allowed: true,
                reason: null,
              },
              launchReadiness: {
                allowed: true,
                reason: null,
              },
            },
          ],
        ]),
      ),
      assertCanCreateParty: vi.fn(),
    };
    const useCase = new ListProjectGamesUseCase(
      gameManagementCatalog as never,
      new ProjectAccessService(
        {
          findById: vi.fn().mockResolvedValue({
            id: projectId,
            organizationId,
          }),
        } as never,
        createWorkspacePermissionServices({ findByOrganizationAndUser: vi.fn().mockResolvedValue({}) } as never)
          .membershipAccess,
      ),
      gamePermissionResolver as GamePermissionsReader,
      gameTypeParser,
    );

    // Act
    const result = await useCase.execute(
      {
        projectId,
        search: 'quiz',
        types: ['QUIZ', 'prediction', 'invalid'],
        sortField: 'title',
        sortDirection: 'asc',
        page: 2,
        pageSize: 9,
      },
      hostUserId,
    );

    // Assert
    expect(gameManagementCatalog.listProjectGames).toHaveBeenCalledWith({
      projectId,
      search: 'quiz',
      types: ['quiz', 'prediction'],
      sortField: 'title',
      sortDirection: 'asc',
      page: 2,
      pageSize: 9,
    });
    expect(result).toEqual({
      items: [
        {
          gameId,
          type: 'quiz',
          title: 'Quiz A',
          description: null,
          createdAt: new Date('2026-03-12T00:00:00.000Z'),
          gameTypeId,
          stageCount: 6,
          permissions: {
            createParty: {
              allowed: true,
              reason: null,
            },
            launchReadiness: {
              allowed: true,
              reason: null,
            },
          },
        },
      ],
      totalCount: 14,
      overallCount: 18,
      page: 2,
      pageSize: 9,
      totalPages: 2,
    });
    expect(gamePermissionResolver.resolveGamePermissions).toHaveBeenCalledWith({
      items: [
        {
          gameId,
          type: 'quiz',
          title: 'Quiz A',
          description: null,
          createdAt: new Date('2026-03-12T00:00:00.000Z'),
          gameTypeId,
          stageCount: 6,
        },
      ],
      hostUserId,
    });
  });

  it('marks games as non-creatable when the host already has an active party elsewhere', async () => {
    // Arrange
    const useCase = new ListProjectGamesUseCase(
      {
        listProjectGames: vi.fn().mockResolvedValue({
          items: [
            {
              gameId,
              type: 'quiz',
              title: 'Quiz A',
              description: null,
              createdAt: new Date('2026-03-12T00:00:00.000Z'),
              gameTypeId,
              stageCount: 6,
            },
          ],
          totalCount: 1,
          overallCount: 1,
          page: 1,
          pageSize: 9,
          totalPages: 1,
        }),
      } as never,
      new ProjectAccessService(
        {
          findById: vi.fn().mockResolvedValue({
            id: projectId,
            organizationId,
          }),
        } as never,
        createWorkspacePermissionServices({ findByOrganizationAndUser: vi.fn().mockResolvedValue({}) } as never)
          .membershipAccess,
      ),
      {
        resolveGamePermissions: vi.fn().mockResolvedValue(
          new Map([
            [
              gameId,
              {
                createParty: {
                  allowed: false,
                  reason: CreatePartyDisabledReason.HOST_HAS_ACTIVE_PARTY,
                },
                launchReadiness: {
                  allowed: true,
                  reason: null,
                },
              },
            ],
          ]),
        ),
        assertCanCreateParty: vi.fn(),
      } as never,
      gameTypeParser,
    );

    // Act
    const result = await useCase.execute({ projectId }, hostUserId);

    // Assert
    expect(result.items[0]?.permissions.createParty).toEqual({
      allowed: false,
      reason: CreatePartyDisabledReason.HOST_HAS_ACTIVE_PARTY,
    });
    expect(result.items[0]?.permissions.launchReadiness).toEqual({
      allowed: true,
      reason: null,
    });
  });

  it('marks games as non-creatable when the game already has an active party', async () => {
    // Arrange
    const useCase = new ListProjectGamesUseCase(
      {
        listProjectGames: vi.fn().mockResolvedValue({
          items: [
            {
              gameId,
              type: 'quiz',
              title: 'Quiz A',
              description: null,
              createdAt: new Date('2026-03-12T00:00:00.000Z'),
              gameTypeId,
              stageCount: 6,
            },
          ],
          totalCount: 1,
          overallCount: 1,
          page: 1,
          pageSize: 9,
          totalPages: 1,
        }),
      } as never,
      new ProjectAccessService(
        {
          findById: vi.fn().mockResolvedValue({
            id: projectId,
            organizationId,
          }),
        } as never,
        createWorkspacePermissionServices({ findByOrganizationAndUser: vi.fn().mockResolvedValue({}) } as never)
          .membershipAccess,
      ),
      {
        resolveGamePermissions: vi.fn().mockResolvedValue(
          new Map([
            [
              gameId,
              {
                createParty: {
                  allowed: false,
                  reason: CreatePartyDisabledReason.ACTIVE_PARTY_EXISTS,
                },
                launchReadiness: {
                  allowed: true,
                  reason: null,
                },
              },
            ],
          ]),
        ),
        assertCanCreateParty: vi.fn(),
      } as never,
      gameTypeParser,
    );

    // Act
    const result = await useCase.execute({ projectId }, hostUserId);

    // Assert
    expect(result.items[0]?.permissions.createParty).toEqual({
      allowed: false,
      reason: CreatePartyDisabledReason.ACTIVE_PARTY_EXISTS,
    });
    expect(result.items[0]?.permissions.launchReadiness).toEqual({
      allowed: true,
      reason: null,
    });
  });

  it('marks games as non-creatable when the game has no configured stages', async () => {
    // Arrange
    const useCase = new ListProjectGamesUseCase(
      {
        listProjectGames: vi.fn().mockResolvedValue({
          items: [
            {
              gameId,
              type: 'quiz',
              title: 'Quiz A',
              description: null,
              createdAt: new Date('2026-03-12T00:00:00.000Z'),
              gameTypeId,
              stageCount: 0,
            },
          ],
          totalCount: 1,
          overallCount: 1,
          page: 1,
          pageSize: 9,
          totalPages: 1,
        }),
      } as never,
      new ProjectAccessService(
        {
          findById: vi.fn().mockResolvedValue({
            id: projectId,
            organizationId,
          }),
        } as never,
        createWorkspacePermissionServices({ findByOrganizationAndUser: vi.fn().mockResolvedValue({}) } as never)
          .membershipAccess,
      ),
      {
        resolveGamePermissions: vi.fn().mockResolvedValue(
          new Map([
            [
              gameId,
              {
                createParty: {
                  allowed: false,
                  reason: CreatePartyDisabledReason.NO_STAGES_AVAILABLE,
                },
                launchReadiness: {
                  allowed: false,
                  reason: LaunchReadinessDisabledReason.NO_STAGES_AVAILABLE,
                },
              },
            ],
          ]),
        ),
        assertCanCreateParty: vi.fn(),
      } as never,
      gameTypeParser,
    );

    // Act
    const result = await useCase.execute({ projectId }, hostUserId);

    // Assert
    expect(result.items[0]?.permissions.createParty).toEqual({
      allowed: false,
      reason: CreatePartyDisabledReason.NO_STAGES_AVAILABLE,
    });
    expect(result.items[0]?.permissions.launchReadiness).toEqual({
      allowed: false,
      reason: LaunchReadinessDisabledReason.NO_STAGES_AVAILABLE,
    });
  });

  it('throws VALIDATION_FAILED when the resolver omits permissions for a listed game', async () => {
    // Arrange
    const useCase = new ListProjectGamesUseCase(
      {
        listProjectGames: vi.fn().mockResolvedValue({
          items: [
            {
              gameId,
              type: 'quiz',
              title: 'Quiz A',
              description: null,
              createdAt: new Date('2026-03-12T00:00:00.000Z'),
              gameTypeId,
              stageCount: 6,
            },
          ],
          totalCount: 1,
          overallCount: 1,
          page: 1,
          pageSize: 9,
          totalPages: 1,
        }),
      } as never,
      new ProjectAccessService(
        {
          findById: vi.fn().mockResolvedValue({
            id: projectId,
            organizationId,
          }),
        } as never,
        createWorkspacePermissionServices({ findByOrganizationAndUser: vi.fn().mockResolvedValue({}) } as never)
          .membershipAccess,
      ),
      {
        resolveGamePermissions: vi.fn().mockResolvedValue(new Map()),
        assertCanCreateParty: vi.fn(),
      } as never,
      gameTypeParser,
    );

    // Act + Assert
    await expect(useCase.execute({ projectId }, hostUserId)).rejects.toThrow(GameErrorCode.VALIDATION_FAILED);
  });
});
