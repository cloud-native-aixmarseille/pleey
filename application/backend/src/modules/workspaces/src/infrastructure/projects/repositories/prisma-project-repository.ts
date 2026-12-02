import { Injectable } from '@nestjs/common';
import { Prisma, type Project as PrismaProject } from '@pleey/backend-database/client';
import { PrismaPartySettingsMapper } from '@pleey/backend-database/mapping';
import { PrismaService } from '@pleey/backend-database/runtime';
import { PaginationQueryNormalizer } from '@pleey/backend-primitives/pagination';
import { ThemeIdentifier } from '@pleey/backend-themes/api';
import type { PaginatedResult } from '@pleey/domain/pagination';
import { OrganizationIdentifier } from '../../../application/shared/services/identifiers/organization-identifier.js';
import { ProjectIdentifier } from '../../../application/shared/services/identifiers/project-identifier.js';
import type { OrganizationId } from '../../../domain/organizations/entities/organization.js';
import { Project, type ProjectId } from '../../../domain/projects/entities/project.js';
import type { ProjectDefaultsInput, ProjectRepository } from '../../../domain/projects/ports/project.repository.js';

@Injectable()
export class PrismaProjectRepository implements ProjectRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly organizationIdentifier: OrganizationIdentifier,
    private readonly projectIdentifier: ProjectIdentifier,
    private readonly paginationQueryNormalizer: PaginationQueryNormalizer,
    private readonly partySettingsMapper: PrismaPartySettingsMapper,
    private readonly themeIdentifier: ThemeIdentifier,
  ) {}

  async create(
    organizationId: OrganizationId,
    name: string,
    description: string | null,
    defaults: ProjectDefaultsInput,
  ): Promise<Project> {
    const project = await this.prisma.project.create({
      data: {
        ...(defaults.defaultThemeId === undefined ? {} : { defaultThemeId: defaults.defaultThemeId }),
        defaultPartySettings:
          defaults.defaultPartySettings === null
            ? Prisma.DbNull
            : this.partySettingsMapper.toPersistedPartySettings(defaults.defaultPartySettings),
        name,
        description,
        organizationId,
      },
    });

    return this.toDomain(project);
  }

  async findById(id: ProjectId): Promise<Project | null> {
    const project = await this.prisma.project.findFirst({
      where: {
        id,
        deletedAt: null,
        organization: {
          deletedAt: null,
        },
      },
    });

    if (!project) {
      return null;
    }

    return this.toDomain(project);
  }

  async countByOrganization(organizationId: OrganizationId): Promise<number> {
    return this.prisma.project.count({
      where: {
        organizationId,
        deletedAt: null,
        organization: {
          deletedAt: null,
        },
      },
    });
  }

  async findPageByOrganization(
    organizationId: OrganizationId,
    page: number,
    pageSize: number,
    search?: string,
  ): Promise<PaginatedResult<Project>> {
    const pagination = this.paginationQueryNormalizer.normalizePage(page, pageSize, search);
    const baseWhere = {
      organizationId,
      deletedAt: null,
      organization: {
        deletedAt: null,
      },
    };
    const filteredWhere = {
      organizationId,
      ...(pagination.search
        ? {
            name: {
              contains: pagination.search,
              mode: 'insensitive' as const,
            },
          }
        : {}),
      deletedAt: null,
      organization: {
        deletedAt: null,
      },
    };
    const [overallCount, totalCount, projects] = await this.prisma.$transaction(
      [
        this.prisma.project.count({ where: baseWhere }),
        this.prisma.project.count({ where: filteredWhere }),
        this.prisma.project.findMany({
          where: filteredWhere,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: pagination.skip,
          take: pagination.pageSize,
        }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );

    return this.paginationQueryNormalizer.toPaginatedResult(
      pagination,
      projects.map((project) => this.toDomain(project)),
      totalCount,
      overallCount,
    );
  }

  async delete(id: ProjectId): Promise<void> {
    await this.prisma.project.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  }

  async update(
    id: ProjectId,
    name: string,
    description: string | null,
    defaults: ProjectDefaultsInput,
  ): Promise<Project> {
    const project = await this.prisma.project.update({
      where: { id },
      data: {
        ...(defaults.defaultThemeId === undefined ? {} : { defaultThemeId: defaults.defaultThemeId }),
        defaultPartySettings:
          defaults.defaultPartySettings === null
            ? Prisma.DbNull
            : this.partySettingsMapper.toPersistedPartySettings(defaults.defaultPartySettings),
        name,
        description,
      },
    });

    return this.toDomain(project);
  }

  private toDomain(project: PrismaProject): Project {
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
