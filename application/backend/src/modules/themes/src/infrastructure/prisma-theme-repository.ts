import { Inject, Injectable } from '@nestjs/common';
import { Prisma, type Theme } from '@pleey/backend-database/client';
import { PrismaService } from '@pleey/backend-database/runtime';
import { PaginationQueryNormalizer } from '@pleey/backend-primitives/pagination';
import type { IdentifierParserPort } from '@pleey/domain/identifier';
import { type OrganizationId } from '@pleey/domain/organization';
import type { PaginationQuery } from '@pleey/domain/pagination';
import type { ThemeDocument, ThemeId } from '@pleey/domain/theme';
import { ThemeAssetIdentifier } from '../application/services/theme-asset-identifier.js';
import { ThemeDocumentValidator } from '../application/services/theme-document-validator.js';
import { ThemeIdentifier } from '../application/services/theme-identifier.js';
import type { ManagedTheme, ThemeAssetId } from '../domain/entities/managed-theme.js';
import { ThemeError, ThemeErrorCode } from '../domain/errors/theme-error.js';
import { ThemeRepository } from '../domain/ports/theme-repository.js';
import { THEME_ORGANIZATION_IDENTIFIER } from './theme-organization-identifier.token.js';
@Injectable()
export class PrismaThemeRepository implements ThemeRepository {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(PaginationQueryNormalizer) private readonly pagination: PaginationQueryNormalizer,
    @Inject(ThemeIdentifier) private readonly themeIdentifier: ThemeIdentifier,
    @Inject(THEME_ORGANIZATION_IDENTIFIER)
    private readonly organizationIdentifier: IdentifierParserPort<OrganizationId>,
    @Inject(ThemeAssetIdentifier) private readonly assetIdentifier: ThemeAssetIdentifier,
    @Inject(ThemeDocumentValidator) private readonly validator: ThemeDocumentValidator,
  ) {}
  async findPage(organizationId: OrganizationId, query: PaginationQuery) {
    const pagination = this.pagination.normalizeQuery(query);
    const baseWhere = { organizationId, organization: { deletedAt: null } };
    const where = {
      ...baseWhere,
      ...(pagination.search ? { name: { contains: pagination.search, mode: 'insensitive' as const } } : {}),
    };
    const [overallCount, totalCount, themes] = await this.prisma.$transaction(
      [
        this.prisma.theme.count({ where: baseWhere }),
        this.prisma.theme.count({ where }),
        this.prisma.theme.findMany({
          where,
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          skip: pagination.skip,
          take: pagination.pageSize,
        }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return this.pagination.toPaginatedResult(
      pagination,
      themes.map((theme) => this.toDomain(theme)),
      totalCount,
      overallCount,
    );
  }
  async findById(organizationId: OrganizationId, id: ThemeId) {
    if (!id.startsWith('custom:')) return null;
    const theme = await this.prisma.theme.findFirst({
      where: { id: id.slice(7), organizationId, organization: { deletedAt: null } },
    });
    return theme ? this.toDomain(theme) : null;
  }
  async save(organizationId: OrganizationId, document: ThemeDocument, id?: ThemeId, expectedRevision?: number) {
    const data = { name: document.name, document: document as unknown as Prisma.InputJsonValue };
    try {
      const theme = id
        ? await this.prisma.theme.update({
            where: { id: id.slice(7), organizationId, revision: expectedRevision },
            data: { ...data, revision: { increment: 1 } },
          })
        : await this.prisma.theme.create({ data: { ...data, organizationId } });
      return this.toDomain(theme);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025')
        throw new ThemeError(ThemeErrorCode.REVISION_CONFLICT, { organizationId, id });
      throw error;
    }
  }
  async assetBelongsToOrganization(organizationId: OrganizationId, id: string) {
    return Boolean(
      await this.prisma.themeAsset.findFirst({
        where: { id, organizationId, organization: { deletedAt: null }, media: { deletedAt: null } },
        select: { id: true },
      }),
    );
  }
  async createAsset(organizationId: OrganizationId, image: { content: Uint8Array; width: number; height: number }) {
    const asset = await this.prisma.themeAsset.create({
      data: {
        organization: { connect: { id: organizationId } },
        width: image.width,
        height: image.height,
        media: { create: { mimeType: 'image/webp', content: new Uint8Array(image.content) } },
      },
    });
    return {
      id: this.assetIdentifier.parse(asset.id),
      url: `/api/theme-assets/${asset.id}`,
      width: asset.width,
      height: asset.height,
    };
  }
  async findAsset(id: ThemeAssetId) {
    const asset = await this.prisma.themeAsset.findFirst({
      where: { id, media: { deletedAt: null } },
      select: { media: { select: { content: true, mimeType: true } } },
    });
    return asset?.media ?? null;
  }
  private toDomain(theme: Theme): ManagedTheme {
    return {
      id: this.themeIdentifier.parse(`custom:${theme.id}`),
      organizationId: this.organizationIdentifier.parse(theme.organizationId),
      revision: theme.revision,
      document: this.validator.parse(theme.document),
      createdAt: theme.createdAt,
      updatedAt: theme.updatedAt,
    };
  }
}
