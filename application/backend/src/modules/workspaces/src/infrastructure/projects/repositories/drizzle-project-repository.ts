import { Injectable } from '@nestjs/common';
import { DatabasePartySettingsMapper } from '@pleey/backend-database/mapping';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { organizations, projects } from '@pleey/backend-database/schema';
import { PaginationQueryNormalizer } from '@pleey/backend-primitives/pagination';
import { ThemeIdentifier } from '@pleey/backend-themes/api';
import type { PaginatedResult } from '@pleey/domain/pagination';
import { and, count, desc, eq, ilike, isNull } from 'drizzle-orm';
import { OrganizationIdentifier } from '../../../application/shared/services/identifiers/organization-identifier.js';
import { ProjectIdentifier } from '../../../application/shared/services/identifiers/project-identifier.js';
import type { OrganizationId } from '../../../domain/organizations/entities/organization.js';
import { Project, type ProjectId } from '../../../domain/projects/entities/project.js';
import { ProjectNotFoundError } from '../../../domain/projects/errors/index.js';
import type { ProjectDefaultsInput, ProjectRepository } from '../../../domain/projects/ports/project.repository.js';

@Injectable()
export class DrizzleProjectRepository implements ProjectRepository {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    private readonly organizationIdentifier: OrganizationIdentifier,
    private readonly projectIdentifier: ProjectIdentifier,
    private readonly paginationQueryNormalizer: PaginationQueryNormalizer,
    private readonly partySettingsMapper: DatabasePartySettingsMapper,
    private readonly themeIdentifier: ThemeIdentifier,
  ) {}

  async create(
    organizationId: OrganizationId,
    name: string,
    description: string | null,
    defaults: ProjectDefaultsInput,
  ): Promise<Project> {
    const [project] = await this.database
      .insert(projects)
      .values({
        organizationId,
        name,
        description,
        defaultThemeId: defaults.defaultThemeId,
        defaultPartySettings:
          defaults.defaultPartySettings === null
            ? null
            : this.partySettingsMapper.toPersistedPartySettings(defaults.defaultPartySettings),
      })
      .returning();
    return this.toDomain(project);
  }

  async findById(id: ProjectId, database: Database = this.database): Promise<Project | null> {
    const [record] = await database
      .select({ project: projects })
      .from(projects)
      .innerJoin(organizations, eq(projects.organizationId, organizations.id))
      .where(and(eq(projects.id, id), isNull(projects.deletedAt), isNull(organizations.deletedAt)))
      .limit(1);
    return record ? this.toDomain(record.project) : null;
  }

  async countByOrganization(organizationId: OrganizationId, database: Database = this.database): Promise<number> {
    const [result] = await database
      .select({ count: count() })
      .from(projects)
      .innerJoin(organizations, eq(projects.organizationId, organizations.id))
      .where(
        and(eq(projects.organizationId, organizationId), isNull(projects.deletedAt), isNull(organizations.deletedAt)),
      );
    return result.count;
  }

  async findPageByOrganization(
    organizationId: OrganizationId,
    page: number,
    pageSize: number,
    search?: string,
  ): Promise<PaginatedResult<Project>> {
    const pagination = this.paginationQueryNormalizer.normalizePage(page, pageSize, search);
    const scope = and(
      eq(projects.organizationId, organizationId),
      isNull(projects.deletedAt),
      isNull(organizations.deletedAt),
    );
    const filtered = and(
      scope,
      pagination.search ? ilike(projects.name, `%${pagination.search.replace(/[\\%_]/g, '\\$&')}%`) : undefined,
    );
    return this.database.transaction(
      async (transaction) => {
        const [overall] = await transaction
          .select({ count: count() })
          .from(projects)
          .innerJoin(organizations, eq(projects.organizationId, organizations.id))
          .where(scope);
        const [total] = await transaction
          .select({ count: count() })
          .from(projects)
          .innerJoin(organizations, eq(projects.organizationId, organizations.id))
          .where(filtered);
        const records = await transaction
          .select({ project: projects })
          .from(projects)
          .innerJoin(organizations, eq(projects.organizationId, organizations.id))
          .where(filtered)
          .orderBy(desc(projects.createdAt), desc(projects.id))
          .offset(pagination.skip)
          .limit(pagination.pageSize);
        return this.paginationQueryNormalizer.toPaginatedResult(
          pagination,
          records.map(({ project }) => this.toDomain(project)),
          total.count,
          overall.count,
        );
      },
      { isolationLevel: 'repeatable read' },
    );
  }

  async update(
    id: ProjectId,
    name: string,
    description: string | null,
    defaults: ProjectDefaultsInput,
  ): Promise<Project> {
    const [project] = await this.database
      .update(projects)
      .set({
        name,
        description,
        defaultThemeId: defaults.defaultThemeId,
        defaultPartySettings:
          defaults.defaultPartySettings === null
            ? null
            : this.partySettingsMapper.toPersistedPartySettings(defaults.defaultPartySettings),
      })
      .where(and(eq(projects.id, id), isNull(projects.deletedAt)))
      .returning();
    if (!project) throw new ProjectNotFoundError({ operation: 'drizzle-project-repository' });
    return this.toDomain(project);
  }

  private toDomain(project: typeof projects.$inferSelect): Project {
    return new Project(
      this.projectIdentifier.parse(project.id),
      project.name,
      project.description,
      this.organizationIdentifier.parse(project.organizationId),
      project.createdAt,
      this.partySettingsMapper.toOptionalPartySettings(project.defaultPartySettings),
      this.themeIdentifier.parse(project.defaultThemeId),
    );
  }
}
