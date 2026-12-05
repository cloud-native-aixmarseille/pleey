export type MediaId = string & { readonly __identifierBrand: "MediaId" };

export interface PublicMediaMetadata {
  readonly id: string;
  readonly mimeType: string;
}

export interface MediaAccessGrant extends PublicMediaMetadata {
  readonly uri: string;
  readonly expiresAt: string;
}

export enum MediaProcessingPurpose {
  QUESTION = "question",
  THEME_ASSET = "theme-asset",
}

export enum MediaProcessingErrorCode {
  NOT_FOUND = "MEDIA_SUBMISSION_NOT_FOUND",
  CONFLICT = "MEDIA_SUBMISSION_CONFLICT",
  ACCESS_REVOKED = "MEDIA_SUBMISSION_ACCESS_REVOKED",
  SUPERSEDED = "MEDIA_SUBMISSION_SUPERSEDED",
  INVALID_INPUT = "MEDIA_SUBMISSION_INVALID_INPUT",
  PROCESSING_FAILED = "MEDIA_SUBMISSION_PROCESSING_FAILED",
}

export enum MediaDeliveryScope {
  QUESTION = "question",
  THEME = "theme",
}
export class MediaDeliveryUrls {
  question(assetId: string, partyId?: string): string {
    const path = `/api/media/${encodeURIComponent(assetId)}`;
    return partyId ? `${path}?partyId=${encodeURIComponent(partyId)}` : path;
  }
  theme(assetId: string): string {
    return `/api/media/${encodeURIComponent(assetId)}?scope=${MediaDeliveryScope.THEME}`;
  }
}
