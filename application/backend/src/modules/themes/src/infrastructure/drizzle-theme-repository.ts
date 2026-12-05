import { Inject, Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { media, organizations, themeAssets, themes } from '@pleey/backend-database/schema';
import { PaginationQueryNormalizer } from '@pleey/backend-primitives/pagination';
import type { IdentifierParserPort } from '@pleey/domain/identifier';
import type { OrganizationId } from '@pleey/domain/organization';
import type { PaginationQuery } from '@pleey/domain/pagination';
import type { ThemeDocument, ThemeId } from '@pleey/domain/theme';
import { and, count, desc, eq, ilike, isNull, sql } from 'drizzle-orm';
import { ThemeAssetIdentifier } from '../application/services/theme-asset-identifier.js';
import { ThemeDocumentValidator } from '../application/services/theme-document-validator.js';
import { ThemeIdentifier } from '../application/services/theme-identifier.js';
import type { ManagedTheme, ThemeAssetId } from '../domain/entities/managed-theme.js';
import { ThemeError, ThemeErrorCode } from '../domain/errors/theme-error.js';
import { ThemeRepository } from '../domain/ports/theme-repository.js';
import { THEME_ORGANIZATION_IDENTIFIER } from './theme-organization-identifier.token.js';

@Injectable()
export class DrizzleThemeRepository implements ThemeRepository {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    @Inject(PaginationQueryNormalizer) private readonly pagination: PaginationQueryNormalizer,
    @Inject(ThemeIdentifier) private readonly themeIdentifier: ThemeIdentifier,
    @Inject(THEME_ORGANIZATION_IDENTIFIER)
    private readonly organizationIdentifier: IdentifierParserPort<OrganizationId>,
    @Inject(ThemeAssetIdentifier) private readonly assetIdentifier: ThemeAssetIdentifier,
    @Inject(ThemeDocumentValidator) private readonly validator: ThemeDocumentValidator,
  ) {}

  async findPage(organizationId: OrganizationId, query: PaginationQuery) {
    const page = this.pagination.normalizeQuery(query);
    const scope = and(eq(themes.organizationId, organizationId), isNull(organizations.deletedAt));
    const filtered = and(
      scope,
      page.search ? ilike(themes.name, `%${page.search.replace(/[\\%_]/g, '\\$&')}%`) : undefined,
    );
    return this.database.transaction(
      async (transaction) => {
        const [overall] = await transaction
          .select({ count: count() })
          .from(themes)
          .innerJoin(organizations, eq(themes.organizationId, organizations.id))
          .where(scope);
        const [total] = await transaction
          .select({ count: count() })
          .from(themes)
          .innerJoin(organizations, eq(themes.organizationId, organizations.id))
          .where(filtered);
        const records = await transaction
          .select({ theme: themes })
          .from(themes)
          .innerJoin(organizations, eq(themes.organizationId, organizations.id))
          .where(filtered)
          .orderBy(desc(themes.updatedAt), desc(themes.id))
          .offset(page.skip)
          .limit(page.pageSize);
        return this.pagination.toPaginatedResult(
          page,
          records.map(({ theme }) => this.toDomain(theme)),
          total.count,
          overall.count,
        );
      },
      { isolationLevel: 'repeatable read' },
    );
  }

  async findById(organizationId: OrganizationId, id: ThemeId) {
    if (!id.startsWith('custom:')) return null;
    const [record] = await this.database
      .select({ theme: themes })
      .from(themes)
      .innerJoin(organizations, eq(themes.organizationId, organizations.id))
      .where(
        and(eq(themes.id, id.slice(7)), eq(themes.organizationId, organizationId), isNull(organizations.deletedAt)),
      )
      .limit(1);
    return record ? this.toDomain(record.theme) : null;
  }

  async save(organizationId: OrganizationId, document: ThemeDocument, id?: ThemeId, expectedRevision?: number) {
    if (id && expectedRevision === undefined)
      throw new ThemeError(ThemeErrorCode.REVISION_CONFLICT, { organizationId, id });
    const [theme] = id
      ? await this.database
          .update(themes)
          .set({ name: document.name, document, revision: sql`${themes.revision} + 1` })
          .where(
            and(
              eq(themes.id, id.slice(7)),
              eq(themes.organizationId, organizationId),
              eq(themes.revision, expectedRevision ?? 0),
            ),
          )
          .returning()
      : await this.database.insert(themes).values({ organizationId, name: document.name, document }).returning();
    if (!theme) throw new ThemeError(ThemeErrorCode.REVISION_CONFLICT, { organizationId, id });
    return this.toDomain(theme);
  }

  async assetBelongsToOrganization(organizationId: OrganizationId, id: string) {
    const [asset] = await this.database
      .select({ id: themeAssets.id })
      .from(themeAssets)
      .innerJoin(organizations, eq(themeAssets.organizationId, organizations.id))
      .innerJoin(media, eq(themeAssets.mediaId, media.id))
      .where(
        and(
          eq(themeAssets.id, id),
          eq(themeAssets.organizationId, organizationId),
          isNull(organizations.deletedAt),
          isNull(media.deletedAt),
        ),
      )
      .limit(1);
    return Boolean(asset);
  }

  async createAsset(organizationId: OrganizationId, image: { content: Uint8Array; width: number; height: number }) {
    return this.database.transaction(async (transaction) => {
      const [binary] = await transaction
        .insert(media)
        .values({ mimeType: 'image/webp', content: Buffer.from(image.content) })
        .returning({ id: media.id });
      const [asset] = await transaction
        .insert(themeAssets)
        .values({ organizationId, mediaId: binary.id, width: image.width, height: image.height })
        .returning();
      return {
        id: this.assetIdentifier.parse(asset.id),
        url: `/api/theme-assets/${asset.id}`,
        width: asset.width,
        height: asset.height,
      };
    });
  }

  async findAsset(id: ThemeAssetId) {
    const [asset] = await this.database
      .select({ content: media.content, mimeType: media.mimeType })
      .from(themeAssets)
      .innerJoin(media, eq(themeAssets.mediaId, media.id))
      .where(and(eq(themeAssets.id, id), isNull(media.deletedAt)))
      .limit(1);
    return asset ?? null;
  }

  private toDomain(theme: typeof themes.$inferSelect): ManagedTheme {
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
