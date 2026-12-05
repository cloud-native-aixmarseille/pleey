import { Inject, Injectable } from '@nestjs/common';
import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
import { MediaProcessingErrorCode } from '@pleey/domain/media';
import type { MediaEncodingProfile } from '../../domain/processing/media-encoding-profile.js';
import { MediaProcessingError } from '../../domain/processing/media-processing-error.js';
import type {
  MediaProcessingOutput,
  MediaProcessingTarget,
} from '../../domain/processing/media-processing-submission.js';

/** Native transaction participant. Implementations and target rules belong to the publishing module. */
export interface LockedMediaPublication {
  readonly organizationId: string;
  readonly profile: MediaEncodingProfile;
  reserve(submissionId: string): Promise<string | null>;
  assertCurrent(submissionId: string): void;
  publish(submissionId: string, assetId: string, output: MediaProcessingOutput): Promise<readonly string[]>;
}
export interface MediaPublication {
  readonly kind: string;
  readonly profile: MediaEncodingProfile;
  lock(
    transaction: DatabaseTransaction,
    targetId: string,
    userId: string,
    expectedOrganization?: string,
  ): Promise<LockedMediaPublication>;
}
export const MediaPublicationsProvider = Symbol('MediaPublications');
@Injectable()
export class MediaPublications {
  constructor(@Inject(MediaPublicationsProvider) private readonly publications: readonly MediaPublication[]) {}
  lock(
    transaction: DatabaseTransaction,
    target: MediaProcessingTarget,
    userId: string,
    expectedOrganization?: string,
  ): Promise<LockedMediaPublication> {
    return this.owner(target.kind).lock(transaction, target.resourceId, userId, expectedOrganization);
  }
  profile(kind: string): MediaEncodingProfile {
    return this.owner(kind).profile;
  }
  private owner(kind: string): MediaPublication {
    const owner = this.publications.find((publication) => publication.kind === kind);
    if (!owner) throw new MediaProcessingError(MediaProcessingErrorCode.INVALID_INPUT);
    return owner;
  }
}
