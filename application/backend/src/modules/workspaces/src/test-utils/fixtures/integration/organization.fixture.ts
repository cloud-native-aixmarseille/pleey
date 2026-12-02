import { type PrismaService } from '@pleey/backend-database/runtime';
import type { OrganizationFixtureParams } from '../unit/organization.fixture.js';
import { createOrganizationFixture } from '../unit/organization.fixture.js';

type PersistedOrganizationFixtureParams = OrganizationFixtureParams;

export const createPersistedOrganizationFixture = async (
  prisma: PrismaService,
  params: PersistedOrganizationFixtureParams = {},
) => {
  const fixture = createOrganizationFixture(params);

  return prisma.organization.create({
    data: {
      name: fixture.name,
      description: fixture.description,
    },
  });
};
