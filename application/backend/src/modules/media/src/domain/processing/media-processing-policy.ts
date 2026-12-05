import { Inject, Injectable } from '@nestjs/common';
import { SHARED_QUESTION_MEDIA_POLICY } from '@pleey/domain/game';
import { MediaProcessingErrorCode, MediaProcessingPurpose } from '@pleey/domain/media';
import { ProcessingStatus } from '@pleey/domain/processing';
import { THEME_ASSET_POLICY } from '@pleey/domain/theme';
import { type MediaMembershipFacts, MediaMembershipPermissions } from './media-membership-permissions.js';
import { MediaProcessingError } from './media-processing-error.js';

interface MediaPublicationAccess {
  readonly organization: { readonly deletedAt: Date | null } | null;
  readonly account: { readonly deletedAt: Date | null; readonly banned: boolean; readonly anonymous: boolean } | null;
  readonly membership: (MediaMembershipFacts & { readonly deletedAt: Date | null }) | null;
  readonly target: { readonly organizationId: string; readonly deletionDates: readonly (Date | null)[] } | null;
  readonly lockedOrganizationId: string;
}
@Injectable()
export class MediaProcessingPolicy {
  constructor(@Inject(MediaMembershipPermissions) private readonly membership: MediaMembershipPermissions) {}
  isTerminal(status: ProcessingStatus): boolean {
    return status === ProcessingStatus.SUCCEEDED || status === ProcessingStatus.FAILED;
  }
  assertAccess(purpose: MediaProcessingPurpose, facts: MediaPublicationAccess): void {
    if (
      !facts.organization ||
      facts.organization.deletedAt ||
      !facts.account ||
      facts.account.deletedAt ||
      facts.account.banned ||
      facts.account.anonymous ||
      !facts.membership ||
      facts.membership.deletedAt ||
      !facts.target ||
      facts.target.deletionDates.some((date) => date !== null) ||
      facts.target.organizationId !== facts.lockedOrganizationId ||
      facts.membership.organizationId !== facts.lockedOrganizationId ||
      (purpose === MediaProcessingPurpose.THEME_ASSET && !this.membership.canManageOrganization(facts.membership))
    ) {
      throw new MediaProcessingError(MediaProcessingErrorCode.ACCESS_REVOKED);
    }
  }
  maximumBytes(purpose: MediaProcessingPurpose): number {
    return purpose === MediaProcessingPurpose.QUESTION
      ? SHARED_QUESTION_MEDIA_POLICY.maxFileSizeBytes
      : THEME_ASSET_POLICY.maxFileSizeBytes;
  }
  assertMetadata(purpose: MediaProcessingPurpose, fileName: string, mimeType: string): void {
    const policy = purpose === MediaProcessingPurpose.QUESTION ? SHARED_QUESTION_MEDIA_POLICY : THEME_ASSET_POLICY;
    if (fileName.length < 1 || fileName.length > 255 || !policy.acceptedMimeTypes.includes(mimeType)) {
      throw new MediaProcessingError(MediaProcessingErrorCode.INVALID_INPUT);
    }
  }
  assertSameRequest(actual: string, expected: string): void {
    if (actual !== expected) throw new MediaProcessingError(MediaProcessingErrorCode.CONFLICT);
  }
  assertCurrentSubmission(current: string | null, expected: string): void {
    if (current !== expected) throw new MediaProcessingError(MediaProcessingErrorCode.SUPERSEDED);
  }
}
