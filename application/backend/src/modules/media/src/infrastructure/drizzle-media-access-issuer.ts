import { Inject, Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import {
  DatabaseMediaAssetStatus,
  games,
  mediaAssets,
  organizations,
  partyMediaAssets,
  projects,
  questions,
  quizzes,
} from '@pleey/backend-database/schema';
import { createDomainError } from '@pleey/backend-primitives/errors';
import { type MediaAccessGrant, MediaDeliveryUrls } from '@pleey/domain/media';
import { and, eq, exists, isNull, or } from 'drizzle-orm';
import { MEDIA_ERROR_DEFINITIONS, MediaErrorCode } from '../domain/enums/media-error-code.enum.js';
import { MediaAccessIssuer } from '../domain/ports/media-access-issuer.port.js';
import { MEDIA_ACCESS_TTL_SECONDS } from './media-config.token.js';

/** Caller use cases authorize the specific authoring or played-content reference before issuing a grant. */
@Injectable()
export class DrizzleMediaAccessIssuer extends MediaAccessIssuer {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    @Inject(MEDIA_ACCESS_TTL_SECONDS) private readonly lifetimeSeconds: number,
    private readonly urls: MediaDeliveryUrls,
  ) {
    super();
  }

  async issue(assetId: string, partyId?: string): Promise<MediaAccessGrant> {
    const authored = this.database
      .select({ id: questions.id })
      .from(questions)
      .innerJoin(quizzes, eq(questions.quizId, quizzes.id))
      .innerJoin(games, eq(quizzes.gameId, games.id))
      .innerJoin(projects, eq(games.projectId, projects.id))
      .innerJoin(organizations, eq(projects.organizationId, organizations.id))
      .where(
        and(
          eq(questions.mediaAssetId, mediaAssets.id),
          isNull(questions.deletedAt),
          isNull(quizzes.deletedAt),
          isNull(games.deletedAt),
          isNull(projects.deletedAt),
          isNull(organizations.deletedAt),
        ),
      );
    const played = this.database
      .select({ id: partyMediaAssets.partyId })
      .from(partyMediaAssets)
      .where(eq(partyMediaAssets.mediaAssetId, mediaAssets.id));
    const [asset] = await this.database
      .select({ id: mediaAssets.id, mimeType: mediaAssets.mimeType, objectKey: mediaAssets.objectKey })
      .from(mediaAssets)
      .where(
        and(
          eq(mediaAssets.id, assetId),
          eq(mediaAssets.status, DatabaseMediaAssetStatus.READY),
          or(exists(authored), exists(played)),
        ),
      )
      .limit(1);
    if (!asset) throw createDomainError(MEDIA_ERROR_DEFINITIONS[MediaErrorCode.MEDIA_UNAVAILABLE], { assetId });
    return {
      id: asset.id,
      mimeType: asset.mimeType,
      uri: this.urls.question(asset.id, partyId),
      expiresAt: new Date(Date.now() + this.lifetimeSeconds * 1000).toISOString(),
    };
  }
}
