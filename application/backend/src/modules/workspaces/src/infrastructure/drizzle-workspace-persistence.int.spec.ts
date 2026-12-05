import {
  DatabasePartyStatus,
  games,
  organizationMembers,
  organizations,
  parties,
  projects,
  users,
} from '@pleey/backend-database/schema';
import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { GameType } from '@pleey/domain/game';
import { OrganizationRole } from '@pleey/domain/organization';
import { DEFAULT_PARTY_SETTINGS } from '@pleey/domain/party';
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { DefaultWorkspaceService } from '../application/organizations/services/default-workspace-service.js';
import { OrganizationErrorCode } from '../domain/organizations/enums/organization-error-code.enum.js';
import { OrganizationMembershipPolicy } from '../domain/organizations/services/organization-membership-policy.js';
import { ProjectErrorCode } from '../domain/projects/enums/project-error-code.enum.js';
import { WorkspacePersistenceFixture } from '../test-utils/fixtures/integration/workspace-persistence.fixture.js';
import { DrizzleDefaultWorkspacePersistence } from './drizzle-default-workspace-persistence.js';
import { DrizzleOrganizationDashboardReader } from './drizzle-organization-dashboard-reader.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;

describe.each([
  { provider: 'PGlite', url: undefined, enabled: true },
  { provider: 'PostgreSQL', url: serverUrl, enabled: Boolean(serverUrl) },
])('$provider workspace persistence', ({ url, enabled }) => {
  it.skipIf(!enabled)(
    'counts active dashboard parties using their persisted status',
    async () => {
      // Arrange
      const fixture = await WorkspacePersistenceFixture.open(url);
      try {
        const userId = backendTestIdentifiers.user(1);
        await fixture.database.insert(users).values({ id: userId, username: 'Host', email: 'host@example.test' });
        const organization = await fixture.organizations.create('Dashboard', null, { defaultPartySettings: null });
        const project = await fixture.projects.create(organization.id, 'Project', null, { defaultPartySettings: null });
        const [game] = await fixture.database
          .insert(games)
          .values({ projectId: project.id, type: GameType.Quiz, title: 'Quiz' })
          .returning();
        await fixture.database.insert(parties).values([
          {
            gameId: game.id,
            hostId: userId,
            pin: '910001',
            status: DatabasePartyStatus.ACTIVE,
            settings: DEFAULT_PARTY_SETTINGS,
            themeDocument: {},
          },
          {
            gameId: game.id,
            hostId: userId,
            pin: '910002',
            status: DatabasePartyStatus.ENDED,
            endedAt: new Date(),
            settings: DEFAULT_PARTY_SETTINGS,
            themeDocument: {},
          },
        ]);
        const reader = new DrizzleOrganizationDashboardReader(fixture.database);
        // Act
        const stats = await reader.getOrganizationDashboardStats(organization.id);
        // Assert
        expect(stats).toMatchObject({ totalParties: 2, activeParties: 1 });
      } finally {
        await fixture.close();
      }
    },
    30_000,
  );

  it.skipIf(!enabled)(
    'provisions registered workspaces atomically and reconciles concurrent native sign-ins',
    async () => {
      const fixture = await WorkspacePersistenceFixture.open(url);
      try {
        const userId = backendTestIdentifiers.user(1);
        await fixture.database.insert(users).values({ id: userId, username: 'New owner', email: 'new@example.test' });
        const service = new DefaultWorkspaceService(new DrizzleDefaultWorkspacePersistence(fixture.database));
        await fixture.database.execute(
          sql`ALTER TABLE projects ADD CONSTRAINT reject_default_project CHECK (name <> 'Default')`,
        );
        await expect(service.ensure(userId)).rejects.toThrow();
        expect(await fixture.database.select().from(organizations)).toEqual([]);
        expect(await fixture.database.select().from(organizationMembers)).toEqual([]);

        await fixture.database.execute(sql`ALTER TABLE projects DROP CONSTRAINT reject_default_project`);
        await Promise.all([service.ensure(userId), service.ensure(userId)]);
        expect(await fixture.database.select().from(organizations)).toHaveLength(1);
        expect(await fixture.database.select().from(organizationMembers)).toHaveLength(1);
        const [project] = await fixture.database.select().from(projects);
        expect(project).toMatchObject({ name: 'Default', defaultPartySettings: DEFAULT_PARTY_SETTINGS });
        await fixture.database.update(projects).set({ deletedAt: new Date() }).where(eq(projects.id, project.id));
        await service.ensure(userId);
        expect(
          await fixture.projects.countByOrganization(
            project.organizationId as typeof project.organizationId &
              import('@pleey/domain/organization').OrganizationId,
          ),
        ).toBe(1);
        await fixture.database.update(users).set({ isAnonymous: true }).where(eq(users.id, userId));
        await expect(service.ensure(userId)).rejects.toMatchObject({ code: 'INSUFFICIENT_PERMISSIONS' });
      } finally {
        await fixture.close();
      }
    },
    30_000,
  );

  it.skipIf(!enabled)(
    'atomically relocates games while competing removals preserve the last project',
    async () => {
      // Arrange: both projects are valid targets until the first removal commits.
      const fixture = await WorkspacePersistenceFixture.open(url);
      try {
        const userId = backendTestIdentifiers.user(1);
        await fixture.database.insert(users).values({ id: userId, username: 'Owner', email: 'owner@example.test' });
        const organization = await fixture.organizations.create('Relocation', null, { defaultPartySettings: null });
        await fixture.members.create(organization.id, userId, OrganizationRole.OWNER);
        const first = await fixture.projects.create(organization.id, 'First', null, { defaultPartySettings: null });
        const second = await fixture.projects.create(organization.id, 'Second', null, { defaultPartySettings: null });
        const [game] = await fixture.database
          .insert(games)
          .values({ projectId: first.id, type: 'quiz', title: 'Retained game' })
          .returning();
        // Act
        const results = await Promise.allSettled([
          fixture.removeProject.execute(first.id, userId, second.id),
          fixture.removeProject.execute(second.id, userId, first.id),
        ]);
        // Assert: exactly one source disappears and its games remain owned by the surviving project.
        expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
        expect(results.find((result) => result.status === 'rejected')).toMatchObject({
          reason: { code: ProjectErrorCode.CANNOT_DELETE_LAST_PROJECT },
        });
        const [retained] = await fixture.database
          .select({ deletedAt: projects.deletedAt, id: games.id })
          .from(games)
          .innerJoin(projects, eq(games.projectId, projects.id))
          .where(eq(games.id, game.id));
        expect(retained).toEqual({ deletedAt: null, id: game.id });
        expect(await fixture.projects.countByOrganization(organization.id)).toBe(1);
      } finally {
        await fixture.close();
      }
    },
    30_000,
  );

  it.skipIf(!enabled)(
    'keeps stable filtered counts, defaults and soft-deletion boundaries',
    async () => {
      // Arrange
      const fixture = await WorkspacePersistenceFixture.open(url);
      try {
        const defaults = { defaultPartySettings: DEFAULT_PARTY_SETTINGS };
        const organization = await fixture.organizations.create('Workshop', null, defaults);
        const first = await fixture.projects.create(organization.id, 'Launch 100%', 'Release', defaults);
        await fixture.projects.create(organization.id, 'Launch checklist', null, { defaultPartySettings: null });
        const deleted = await fixture.projects.create(organization.id, 'Launch removed', null, defaults);
        await fixture.database.update(projects).set({ deletedAt: new Date() }).where(eq(projects.id, deleted.id));
        // Act
        const page = await fixture.projects.findPageByOrganization(organization.id, 1, 25, '  100%  ');
        // Assert
        expect(page).toMatchObject({
          totalCount: 1,
          overallCount: 2,
          items: [{ id: first.id, defaultPartySettings: DEFAULT_PARTY_SETTINGS }],
        });
        expect((await fixture.organizations.findByName('Workshop'))?.id).toBe(organization.id);
        await fixture.database
          .update(organizations)
          .set({ deletedAt: new Date() })
          .where(eq(organizations.id, organization.id));
        expect(await fixture.projects.findById(first.id)).toBeNull();
        expect(await fixture.projects.countByOrganization(organization.id)).toBe(0);
      } finally {
        await fixture.close();
      }
    },
    30_000,
  );

  it.skipIf(!enabled)(
    'restores membership identity and filters both organization and user pages',
    async () => {
      // Arrange
      const fixture = await WorkspacePersistenceFixture.open(url);
      try {
        const userId = backendTestIdentifiers.user(1);
        await fixture.database.insert(users).values({ id: userId, username: 'Rocket', email: 'rocket@example.test' });
        const first = await fixture.organizations.create('First group', null, { defaultPartySettings: null });
        const second = await fixture.organizations.create('Second studio', null, { defaultPartySettings: null });
        const membership = await fixture.members.create(first.id, userId, OrganizationRole.MEMBER);
        await fixture.members.create(second.id, userId, OrganizationRole.OWNER);
        // Act
        await fixture.members.delete(membership.id);
        expect(await fixture.members.findById(membership.id)).toBeNull();
        const restored = await fixture.members.create(first.id, userId, OrganizationRole.MANAGER);
        // Assert
        expect(restored).toMatchObject({ id: membership.id, role: OrganizationRole.MANAGER });
        expect(await fixture.members.findPageByUser(userId, 1, 25, 'studio')).toMatchObject({
          overallCount: 2,
          totalCount: 1,
          items: [{ organizationId: second.id }],
        });
        expect(await fixture.members.findPageByOrganization(first.id, 1, 25, '  rocket  ')).toMatchObject({
          overallCount: 1,
          totalCount: 1,
          items: [{ id: membership.id }],
        });
        await expect(fixture.members.create(first.id, userId, OrganizationRole.OWNER)).rejects.toThrow(
          OrganizationErrorCode.MEMBER_ALREADY_EXISTS,
        );
      } finally {
        await fixture.close();
      }
    },
    30_000,
  );

  it.skipIf(!enabled)(
    'serializes competing demotions and preserves the last organization owner',
    async () => {
      // Arrange
      const fixture = await WorkspacePersistenceFixture.open(url);
      try {
        const organization = await fixture.organizations.create('Owner race', null, { defaultPartySettings: null });
        const owners = [];
        for (const number of [1, 2]) {
          const userId = backendTestIdentifiers.user(number);
          await fixture.database
            .insert(users)
            .values({ id: userId, username: `Owner ${number}`, email: `owner${number}@example.test` });
          owners.push(await fixture.members.create(organization.id, userId, OrganizationRole.OWNER));
        }
        const policy = new OrganizationMembershipPolicy();
        // Act
        const outcomes = await Promise.allSettled(
          owners.map((owner) =>
            fixture.members.withOrganizationLock(organization.id, async (members) => {
              const current = await members.findById(owner.id);
              if (!current) throw new Error('Expected the persisted owner');
              policy.assertAllowed(
                policy.changeRole(
                  current,
                  current,
                  OrganizationRole.MEMBER,
                  await members.countOwnersByOrganization(organization.id),
                ),
                { memberId: owner.id },
              );
              return members.updateRole(owner.id, OrganizationRole.MEMBER);
            }),
          ),
        );
        // Assert
        expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
        expect(outcomes.find((outcome) => outcome.status === 'rejected')).toMatchObject({
          reason: { code: OrganizationErrorCode.CANNOT_REMOVE_LAST_OWNER },
        });
        expect(await fixture.members.countOwnersByOrganization(organization.id)).toBe(1);
      } finally {
        await fixture.close();
      }
    },
    30_000,
  );
});
