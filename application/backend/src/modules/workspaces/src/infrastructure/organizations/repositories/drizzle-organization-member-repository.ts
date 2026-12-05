import { Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { organizationMembers, organizations, users } from '@pleey/backend-database/schema';
import { PaginationQueryNormalizer } from '@pleey/backend-primitives/pagination';
import type { UserId } from '@pleey/domain/identity';
import { OrganizationRole } from '@pleey/domain/organization';
import type { PaginatedResult } from '@pleey/domain/pagination';
import { and, asc, count, desc, eq, ilike, isNotNull, isNull, type SQL } from 'drizzle-orm';
import { OrganizationIdentifier } from '../../../application/shared/services/identifiers/organization-identifier.js';
import { OrganizationMemberIdentifier } from '../../../application/shared/services/identifiers/organization-member-identifier.js';
import type { OrganizationId } from '../../../domain/organizations/entities/organization.js';
import {
  OrganizationMember,
  type OrganizationMemberId,
} from '../../../domain/organizations/entities/organization-member.js';
import {
  MemberAlreadyExistsError,
  MemberNotFoundError,
  OrganizationNotFoundError,
} from '../../../domain/organizations/errors/index.js';
import type {
  OrganizationMemberRepository,
  OrganizationMemberWriteContext,
} from '../../../domain/organizations/ports/organization-member.repository.js';

@Injectable()
export class DrizzleOrganizationMemberRepository implements OrganizationMemberRepository {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    private readonly organizationIdentifier: OrganizationIdentifier,
    private readonly organizationMemberIdentifier: OrganizationMemberIdentifier,
    private readonly paginationQueryNormalizer: PaginationQueryNormalizer,
  ) {}

  async withOrganizationLock<T>(
    organizationId: OrganizationId,
    operation: (members: OrganizationMemberWriteContext) => Promise<T>,
  ): Promise<T> {
    return this.database.transaction(async (transaction) => {
      const [organization] = await transaction
        .select({ id: organizations.id })
        .from(organizations)
        .where(and(eq(organizations.id, organizationId), isNull(organizations.deletedAt)))
        .for('update');
      if (!organization) throw new OrganizationNotFoundError({ operation: 'drizzle-organization-member-repository' });
      const scope = eq(organizationMembers.organizationId, organizationId);
      return operation({
        findById: (id) => this.findOne(and(scope, eq(organizationMembers.id, id)), transaction),
        findByOrganizationAndUser: (requestedOrganizationId, userId) =>
          requestedOrganizationId === organizationId
            ? this.findOne(and(scope, eq(organizationMembers.userId, userId)), transaction)
            : Promise.resolve(null),
        countOwnersByOrganization: (requestedOrganizationId) =>
          requestedOrganizationId === organizationId
            ? this.countOwners(organizationId, transaction)
            : Promise.resolve(0),
        updateRole: (id, role) => this.writeRole(id, role, transaction, scope),
        delete: async (id) => {
          await transaction
            .update(organizationMembers)
            .set({ deletedAt: new Date() })
            .where(and(scope, eq(organizationMembers.id, id), isNull(organizationMembers.deletedAt)));
        },
      });
    });
  }

  async create(organizationId: OrganizationId, userId: UserId, role: OrganizationRole): Promise<OrganizationMember> {
    const [record] = await this.database
      .insert(organizationMembers)
      .values({ organizationId, userId, role })
      .onConflictDoUpdate({
        target: [organizationMembers.organizationId, organizationMembers.userId],
        set: { role, deletedAt: null, joinedAt: new Date() },
        setWhere: isNotNull(organizationMembers.deletedAt),
      })
      .returning({ id: organizationMembers.id });
    if (!record) throw new MemberAlreadyExistsError({ operation: 'drizzle-organization-member-repository' });
    const member = await this.findOne(eq(organizationMembers.id, record.id));
    if (!member) throw new MemberNotFoundError({ operation: 'drizzle-organization-member-repository' });
    return member;
  }

  findById(id: OrganizationMemberId): Promise<OrganizationMember | null> {
    return this.findOne(eq(organizationMembers.id, id));
  }

  findByOrganizationAndUser(
    organizationId: OrganizationId,
    userId: UserId,
    database: Database = this.database,
  ): Promise<OrganizationMember | null> {
    return this.findOne(
      and(eq(organizationMembers.organizationId, organizationId), eq(organizationMembers.userId, userId)),
      database,
    );
  }

  countOwnersByOrganization(organizationId: OrganizationId): Promise<number> {
    return this.countOwners(organizationId, this.database);
  }

  findPageByOrganization(
    organizationId: OrganizationId,
    page: number,
    pageSize: number,
    search?: string,
  ): Promise<PaginatedResult<OrganizationMember>> {
    return this.findPage(eq(organizationMembers.organizationId, organizationId), 'username', page, pageSize, search);
  }

  findPageByUser(
    userId: UserId,
    page: number,
    pageSize: number,
    search?: string,
  ): Promise<PaginatedResult<OrganizationMember>> {
    return this.findPage(eq(organizationMembers.userId, userId), 'organization', page, pageSize, search);
  }

  updateRole(id: OrganizationMemberId, role: OrganizationRole): Promise<OrganizationMember> {
    return this.writeRole(id, role, this.database);
  }

  async delete(id: OrganizationMemberId): Promise<void> {
    await this.database
      .update(organizationMembers)
      .set({ deletedAt: new Date() })
      .where(eq(organizationMembers.id, id));
  }

  private selectMembers(database: Database) {
    return database
      .select({ member: organizationMembers, username: users.username })
      .from(organizationMembers)
      .innerJoin(users, eq(users.id, organizationMembers.userId))
      .innerJoin(organizations, eq(organizations.id, organizationMembers.organizationId));
  }

  private async findOne(condition: SQL | undefined, database = this.database): Promise<OrganizationMember | null> {
    const [record] = await this.selectMembers(database)
      .where(and(condition, isNull(organizationMembers.deletedAt), isNull(organizations.deletedAt)))
      .limit(1);
    return record ? this.toDomain(record) : null;
  }

  private async countOwners(organizationId: OrganizationId, database: Database): Promise<number> {
    const [result] = await database
      .select({ count: count() })
      .from(organizationMembers)
      .innerJoin(organizations, eq(organizationMembers.organizationId, organizations.id))
      .where(
        and(
          eq(organizationMembers.organizationId, organizationId),
          eq(organizationMembers.role, OrganizationRole.OWNER),
          isNull(organizationMembers.deletedAt),
          isNull(organizations.deletedAt),
        ),
      );
    return result.count;
  }

  private async writeRole(
    id: OrganizationMemberId,
    role: OrganizationRole,
    database: Database,
    scope?: SQL,
  ): Promise<OrganizationMember> {
    const [record] = await database
      .update(organizationMembers)
      .set({ role })
      .where(and(scope, eq(organizationMembers.id, id), isNull(organizationMembers.deletedAt)))
      .returning({ id: organizationMembers.id });
    const member = record ? await this.findOne(eq(organizationMembers.id, record.id), database) : null;
    if (!member) throw new MemberNotFoundError({ operation: 'drizzle-organization-member-repository' });
    return member;
  }

  private async findPage(
    scope: SQL,
    searchField: 'username' | 'organization',
    page: number,
    pageSize: number,
    search?: string,
  ): Promise<PaginatedResult<OrganizationMember>> {
    const pagination = this.paginationQueryNormalizer.normalizePage(page, pageSize, search);
    const active = and(scope, isNull(organizationMembers.deletedAt), isNull(organizations.deletedAt));
    const filtered = and(
      active,
      pagination.search
        ? ilike(
            searchField === 'username' ? users.username : organizations.name,
            `%${pagination.search.replace(/[\\%_]/g, '\\$&')}%`,
          )
        : undefined,
    );
    return this.database.transaction(
      async (transaction) => {
        const [overall] = await transaction
          .select({ count: count() })
          .from(organizationMembers)
          .innerJoin(users, eq(users.id, organizationMembers.userId))
          .innerJoin(organizations, eq(organizations.id, organizationMembers.organizationId))
          .where(active);
        const [total] = await transaction
          .select({ count: count() })
          .from(organizationMembers)
          .innerJoin(users, eq(users.id, organizationMembers.userId))
          .innerJoin(organizations, eq(organizations.id, organizationMembers.organizationId))
          .where(filtered);
        const direction = searchField === 'username' ? asc : desc;
        const records = await this.selectMembers(transaction)
          .where(filtered)
          .orderBy(direction(organizationMembers.joinedAt), direction(organizationMembers.id))
          .offset(pagination.skip)
          .limit(pagination.pageSize);
        return this.paginationQueryNormalizer.toPaginatedResult(
          pagination,
          records.map((record) => this.toDomain(record)),
          total.count,
          overall.count,
        );
      },
      { isolationLevel: 'repeatable read' },
    );
  }

  private toDomain({
    member,
    username,
  }: {
    member: typeof organizationMembers.$inferSelect;
    username: string;
  }): OrganizationMember {
    return new OrganizationMember(
      this.organizationMemberIdentifier.parse(member.id),
      this.organizationIdentifier.parse(member.organizationId),
      member.userId as UserId,
      username,
      member.role as OrganizationRole,
      member.joinedAt,
    );
  }
}
