import {
  applyMockFactoryConfig,
  type MockFactoryConfig,
  type MockFactoryMethodKinds,
  mockFn,
} from '@pleey/backend-primitives/testing';
import type { Mocked } from 'vitest';
import type { OrganizationRepository } from '../../domain/organizations/ports/organization.repository.js';
import type { OrganizationMemberRepository } from '../../domain/organizations/ports/organization-member.repository.js';

const ORGANIZATION_MEMBER_REPOSITORY_METHOD_KINDS: MockFactoryMethodKinds<OrganizationMemberRepository> = {
  resolved: [
    'create',
    'findById',
    'findByOrganizationAndUser',
    'countOwnersByOrganization',
    'findPageByOrganization',
    'findLatestByUser',
    'findPageByUser',
    'updateRole',
    'delete',
  ],
  returned: [],
};

const ORGANIZATION_REPOSITORY_METHOD_KINDS: MockFactoryMethodKinds<OrganizationRepository> = {
  resolved: ['create', 'update', 'findById', 'findByIds', 'findByName'],
  returned: [],
};

export const createOrganizationMemberRepositoryMock = (
  config: MockFactoryConfig<OrganizationMemberRepository> = {},
): Mocked<OrganizationMemberRepository> => {
  const mock: Mocked<OrganizationMemberRepository> = {
    withOrganizationLock: mockFn<OrganizationMemberRepository['withOrganizationLock']>().mockImplementation(
      async (_organizationId, operation) => operation(mock),
    ) as Mocked<OrganizationMemberRepository>['withOrganizationLock'],
    create: mockFn<OrganizationMemberRepository['create']>(),
    findById: mockFn<OrganizationMemberRepository['findById']>(),
    findByOrganizationAndUser: mockFn<OrganizationMemberRepository['findByOrganizationAndUser']>(),
    countOwnersByOrganization: mockFn<OrganizationMemberRepository['countOwnersByOrganization']>(),
    findPageByOrganization: mockFn<OrganizationMemberRepository['findPageByOrganization']>(),
    findLatestByUser: mockFn<OrganizationMemberRepository['findLatestByUser']>(),
    findPageByUser: mockFn<OrganizationMemberRepository['findPageByUser']>(),
    updateRole: mockFn<OrganizationMemberRepository['updateRole']>(),
    delete: mockFn<OrganizationMemberRepository['delete']>(),
  };

  applyMockFactoryConfig(mock, config, ORGANIZATION_MEMBER_REPOSITORY_METHOD_KINDS);
  return mock;
};

export const createOrganizationRepositoryMock = (
  config: MockFactoryConfig<OrganizationRepository> = {},
): Mocked<OrganizationRepository> => {
  const mock: Mocked<OrganizationRepository> = {
    create: mockFn<OrganizationRepository['create']>(),
    update: mockFn<OrganizationRepository['update']>(),
    findById: mockFn<OrganizationRepository['findById']>(),
    findByIds: mockFn<OrganizationRepository['findByIds']>(),
    findByName: mockFn<OrganizationRepository['findByName']>(),
  };

  applyMockFactoryConfig(mock, config, ORGANIZATION_REPOSITORY_METHOD_KINDS);
  return mock;
};
