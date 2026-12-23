import { NodeAdapter } from '@nestjs/platform-node';
import 'reflect-metadata';
import * as path from 'node:path';
import { ApolloDriver, type ApolloDriverConfig } from '@nestjs/apollo';
import { type INestApplication, Module, ValidationPipe } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { Test } from '@nestjs/testing';
import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import {
  AddMemberToOrganizationUseCase,
  CreateOrganizationUseCase,
  GetOrganizationDashboardUseCase,
  ListOrganizationMembersUseCase,
  ListUserOrganizationsUseCase,
  OrganizationIdentifier,
  OrganizationMemberIdentifier,
  RemoveMemberFromOrganizationUseCase,
  UpdateOrganizationMemberRoleUseCase,
  UpdateOrganizationUseCase,
} from '@pleey/backend-workspaces/application';
import { OrganizationErrorCode } from '@pleey/backend-workspaces/domain';
import { OrganizationRole } from '@pleey/domain/organization';
import { I18nJsonLoader, I18nModule } from 'nestjs-i18n';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { RegisteredAccountGuard } from '../../identity/shared/guards/registered-account-guard.js';
import { ErrorCodeHttpStatusService } from '../../shared/error-handling/error-code-http-status.service.js';
import { ERROR_CODE_HTTP_STATUS_RESOLVERS } from '../../shared/error-handling/error-code-http-status-resolvers.token.js';
import { ERROR_CODE_TRANSLATORS } from '../../shared/error-handling/error-code-translators.token.js';
import { ErrorTranslationService } from '../../shared/error-handling/error-translation-service.js';
import { I18nHttpExceptionFilter } from '../../shared/error-handling/i18n-http-exception-filter.js';
import { OrganizationErrorHttpStatusService } from '../shared/error-handling/organization-error-http-status.service.js';
import { OrganizationErrorTranslationService } from '../shared/error-handling/organization-error-translation.service.js';
import { OrganizationResolver } from './organization-resolver.js';

const addMemberToOrganizationUseCase = {
  execute: vi.fn(),
};

const createOrganizationUseCase = {
  execute: vi.fn(),
};

const updateOrganizationUseCase = {
  execute: vi.fn(),
};

const listUserOrganizationsUseCase = {
  execute: vi.fn(),
};

const listOrganizationMembersUseCase = {
  execute: vi.fn(),
};

const removeMemberFromOrganizationUseCase = {
  execute: vi.fn(),
};

const updateOrganizationMemberRoleUseCase = {
  execute: vi.fn(),
};

const getOrganizationDashboardUseCase = {
  execute: vi.fn(),
};

const organizationIdentifier = {
  parse: vi.fn((value: string) => value),
};

const organizationMemberIdentifier = {
  parse: vi.fn((value: string) => value),
};

@Module({
  imports: [
    GraphQLModule.forRoot<ApolloDriverConfig>({
      autoSchemaFile: true,
      context: () => ({ req: { user: { id: 10 } } }),
      driver: ApolloDriver,
      sortSchema: true,
    }),
    I18nModule.forRoot({
      fallbackLanguage: 'en',
      loader: I18nJsonLoader,
      loaderOptions: {
        path: path.dirname(path.dirname(require.resolve('@pleey/backend-http/i18n/en/auth.json'))),
        watch: false,
      },
    }),
  ],
  providers: [
    OrganizationResolver,
    OrganizationErrorTranslationService,
    OrganizationErrorHttpStatusService,
    {
      provide: CreateOrganizationUseCase,
      useValue: createOrganizationUseCase,
    },
    {
      provide: UpdateOrganizationUseCase,
      useValue: updateOrganizationUseCase,
    },
    {
      provide: ListUserOrganizationsUseCase,
      useValue: listUserOrganizationsUseCase,
    },
    {
      provide: ListOrganizationMembersUseCase,
      useValue: listOrganizationMembersUseCase,
    },
    {
      provide: AddMemberToOrganizationUseCase,
      useValue: addMemberToOrganizationUseCase,
    },
    {
      provide: RemoveMemberFromOrganizationUseCase,
      useValue: removeMemberFromOrganizationUseCase,
    },
    {
      provide: UpdateOrganizationMemberRoleUseCase,
      useValue: updateOrganizationMemberRoleUseCase,
    },
    {
      provide: GetOrganizationDashboardUseCase,
      useValue: getOrganizationDashboardUseCase,
    },
    {
      provide: OrganizationIdentifier,
      useValue: organizationIdentifier,
    },
    {
      provide: OrganizationMemberIdentifier,
      useValue: organizationMemberIdentifier,
    },
    {
      provide: ERROR_CODE_TRANSLATORS,
      useFactory: (organizationErrorTranslationService: OrganizationErrorTranslationService) => [
        organizationErrorTranslationService,
      ],
      inject: [OrganizationErrorTranslationService],
    },
    {
      provide: ERROR_CODE_HTTP_STATUS_RESOLVERS,
      useFactory: (organizationErrorHttpStatusService: OrganizationErrorHttpStatusService) => [
        organizationErrorHttpStatusService,
      ],
      inject: [OrganizationErrorHttpStatusService],
    },
    ErrorTranslationService,
    ErrorCodeHttpStatusService,
  ],
})
class TestOrganizationGraphqlModule {}

describe('OrganizationResolver', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleBuilder = Test.createTestingModule({
      imports: [TestOrganizationGraphqlModule],
    });

    moduleBuilder.overrideGuard(RegisteredAccountGuard).useValue({
      canActivate: () => true,
    });

    const moduleRef = await moduleBuilder.compile();

    app = moduleRef.createNestApplication(new NodeAdapter());
    app.useGlobalFilters(
      new I18nHttpExceptionFilter(moduleRef.get(ErrorTranslationService), moduleRef.get(ErrorCodeHttpStatusService)),
    );
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );

    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('returns the translated organization error when adding a missing member by identifier', async () => {
    // Arrange
    addMemberToOrganizationUseCase.execute.mockRejectedValueOnce(
      new Error(OrganizationErrorCode.MEMBER_USER_NOT_FOUND),
    );

    // Act
    const response = await request(app.getHttpServer())
      .post('/graphql')
      .send({
        query: `mutation AddOrganizationMember($organizationId: ID!, $input: AddOrganizationMemberInput!) {
          addOrganizationMember(organizationId: $organizationId, input: $input) {
            id
            organizationId
            userId
            username
            role
            joinedAt
          }
        }`,
        variables: {
          organizationId: backendTestIdentifiers.organization(7),
          input: {
            usernameOrEmail: 'missing-user',
            role: 'MEMBER',
          },
        },
      });

    // Assert
    expect(response.status).toBe(200);
    expect(response.body.data).toBeNull();
    expect(response.body.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          message: 'No user matches that username or email',
          path: ['addOrganizationMember'],
          extensions: expect.objectContaining({
            code: OrganizationErrorCode.MEMBER_USER_NOT_FOUND,
          }),
        }),
      ]),
    );
    expect(addMemberToOrganizationUseCase.execute).toHaveBeenCalledWith(
      backendTestIdentifiers.organization(7),
      {
        role: OrganizationRole.MEMBER,
        usernameOrEmail: 'missing-user',
      },
      10,
    );
    expect(organizationIdentifier.parse).toHaveBeenCalledWith(backendTestIdentifiers.organization(7));
  });

  it('forwards organization member search filters with a UUID organization id', async () => {
    // Arrange
    listOrganizationMembersUseCase.execute.mockResolvedValueOnce({
      items: [],
      totalCount: 0,
      overallCount: 0,
      page: 1,
      pageSize: 25,
      totalPages: 1,
    });

    // Act
    const response = await request(app.getHttpServer())
      .post('/graphql')
      .send({
        query: `query OrganizationMembers($input: OrganizationMembersInput!) {
          organizationMembers(input: $input) {
            items {
              id
            }
            totalCount
            overallCount
            page
            pageSize
            totalPages
          }
        }`,
        variables: {
          input: {
            organizationId: backendTestIdentifiers.organization(7),
            page: 1,
            pageSize: 25,
            search: 'captain',
          },
        },
      });

    // Assert
    expect(response.status).toBe(200);
    expect(response.body.errors).toBeUndefined();
    expect(listOrganizationMembersUseCase.execute).toHaveBeenCalledWith(
      {
        organizationId: backendTestIdentifiers.organization(7),
        page: 1,
        pageSize: 25,
        search: 'captain',
      },
      10,
    );
    expect(organizationIdentifier.parse).toHaveBeenCalledWith(backendTestIdentifiers.organization(7));
  });

  it('coerces numeric GraphQL member search ids to strings before parsing', async () => {
    // Arrange
    listOrganizationMembersUseCase.execute.mockResolvedValueOnce({
      items: [],
      totalCount: 0,
      overallCount: 0,
      page: 1,
      pageSize: 25,
      totalPages: 1,
    });

    // Act
    const response = await request(app.getHttpServer())
      .post('/graphql')
      .send({
        query: `query OrganizationMembers($input: OrganizationMembersInput!) {
          organizationMembers(input: $input) {
            items {
              id
            }
            totalCount
            overallCount
            page
            pageSize
            totalPages
          }
        }`,
        variables: {
          input: {
            organizationId: 7,
            page: 1,
            pageSize: 25,
            search: 'captain',
          },
        },
      });

    // Assert
    expect(response.status).toBe(200);
    expect(response.body.errors).toBeUndefined();
    expect(listOrganizationMembersUseCase.execute).toHaveBeenCalledWith(
      {
        organizationId: '7',
        page: 1,
        pageSize: 25,
        search: 'captain',
      },
      10,
    );
    expect(organizationIdentifier.parse).toHaveBeenCalledWith('7');
  });

  it('updates an organization member role', async () => {
    // Arrange
    updateOrganizationMemberRoleUseCase.execute.mockResolvedValueOnce({
      id: backendTestIdentifiers.organizationMember(18),
      organizationId: backendTestIdentifiers.organization(7),
      userId: 42,
      username: 'captain',
      role: OrganizationRole.MANAGER,
      joinedAt: new Date('2026-03-20T10:00:00.000Z'),
    });

    // Act
    const response = await request(app.getHttpServer())
      .post('/graphql')
      .send({
        query: `mutation UpdateOrganizationMemberRole($memberId: ID!, $input: UpdateOrganizationMemberRoleInput!) {
          updateOrganizationMemberRole(memberId: $memberId, input: $input) {
            id
            organizationId
            userId
            username
            role
            joinedAt
          }
        }`,
        variables: {
          memberId: backendTestIdentifiers.organizationMember(18),
          input: {
            role: 'MANAGER',
          },
        },
      });

    // Assert
    expect(response.status).toBe(200);
    expect(response.body.errors).toBeUndefined();
    expect(response.body.data.updateOrganizationMemberRole).toEqual(
      expect.objectContaining({
        id: backendTestIdentifiers.organizationMember(18),
        organizationId: backendTestIdentifiers.organization(7),
        userId: '42',
        username: 'captain',
        role: 'MANAGER',
      }),
    );
    expect(updateOrganizationMemberRoleUseCase.execute).toHaveBeenCalledWith(
      backendTestIdentifiers.organizationMember(18),
      OrganizationRole.MANAGER,
      10,
    );
  });
});
