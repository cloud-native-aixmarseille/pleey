import { PrismaPartySettingsMapper } from '@pleey/backend-database/mapping';
import { PrismaIntegrationTestHarness } from '@pleey/backend-database/testing';
import { ThemeIdentifier } from '@pleey/backend-themes/application';
import { describe, expect, it } from 'vitest';
import { OrganizationIdentifier } from '../../../application/shared/services/identifiers/organization-identifier.js';
import { createOrganizationFixture } from '../../../test-utils/fixtures/unit/organization.fixture.js';
import { PrismaOrganizationRepository } from './prisma-organization-repository.js';

const hasDatabase = Boolean((process.env.DATABASE_URL ?? '').trim());
const describeIfDatabase = hasDatabase ? describe : describe.skip;

describeIfDatabase('PrismaOrganizationRepository', () => {
  const harness = new PrismaIntegrationTestHarness(PrismaOrganizationRepository, [
    OrganizationIdentifier,
    PrismaPartySettingsMapper,
    ThemeIdentifier,
  ]);

  const createdOrganizationIds: string[] = [];
  harness.addCleanupStep(async (prisma) => {
    if (createdOrganizationIds.length) {
      await prisma.organization.deleteMany({ where: { id: { in: createdOrganizationIds } } });
    }
  });

  it('creates and finds organizations', async () => {
    // Arrange
    const unique = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const organizationFixture = createOrganizationFixture({
      name: `Org ${unique}`,
      description: 'desc',
    });

    const created = await harness.repository.create(organizationFixture.name, organizationFixture.description, {
      defaultPartySettings: null,
    });
    createdOrganizationIds.push(created.id);

    // Act
    const byId = await harness.repository.findById(created.id);
    // Assert
    expect(byId?.name).toBe(organizationFixture.name);

    const byName = await harness.repository.findByName(organizationFixture.name);
    expect(byName?.id).toBe(created.id);
  });
});
