import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '@pleey/backend-database/runtime';
import { createDomainError } from '@pleey/backend-primitives/errors';
import type { MediaAccessGrant } from '@pleey/domain/media';
import { MEDIA_ERROR_DEFINITIONS, MediaErrorCode } from '../domain/enums/media-error-code.enum.js';
import { MediaAccessIssuer } from '../domain/ports/media-access-issuer.port.js';
import { MediaObjectStorage } from '../domain/ports/media-object-storage.port.js';

@Injectable()
export class PrismaMediaAccessIssuer extends MediaAccessIssuer {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(MediaObjectStorage) private readonly storage: MediaObjectStorage,
  ) {
    super();
  }

  async issue(assetId: string): Promise<MediaAccessGrant> {
    const asset = await this.prisma.mediaAsset.findFirst({
      where: {
        id: assetId,
        status: 'ready',
        question: {
          is: {
            deletedAt: null,
            quiz: {
              deletedAt: null,
              game: {
                deletedAt: null,
                project: { deletedAt: null, organization: { deletedAt: null } },
              },
            },
          },
        },
      },
      select: { id: true, mimeType: true, objectKey: true },
    });
    if (!asset) {
      throw createDomainError(MEDIA_ERROR_DEFINITIONS[MediaErrorCode.MEDIA_UNAVAILABLE], { assetId });
    }
    const grant = await this.storage.signReadUrl(asset.objectKey);
    return { id: asset.id, mimeType: asset.mimeType, ...grant };
  }
}
