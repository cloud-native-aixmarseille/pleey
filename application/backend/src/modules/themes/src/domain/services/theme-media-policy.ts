import { Injectable } from '@nestjs/common';
import { type MediaEncodingProfile, MediaProcessingError } from '@pleey/backend-media/contracts';
import { MediaProcessingErrorCode } from '@pleey/domain/media';
import { THEME_ASSET_POLICY } from '@pleey/domain/theme';
@Injectable()
export class ThemeMediaPolicy {
  readonly profile: MediaEncodingProfile = {
    maximumInputBytes: THEME_ASSET_POLICY.maxFileSizeBytes,
    acceptedMimeTypes: THEME_ASSET_POLICY.acceptedMimeTypes,
    image: {
      maximumPixels: THEME_ASSET_POLICY.maxInputPixels,
      maximumBytes: THEME_ASSET_POLICY.maxFileSizeBytes,
      resize: null,
      qualities: [85],
    },
    audio: null,
    video: null,
  };
  assertAccess(managementAllowed: boolean, organizationId: string, expectedOrganization: string): void {
    if (!managementAllowed || organizationId !== expectedOrganization)
      throw new MediaProcessingError(MediaProcessingErrorCode.ACCESS_REVOKED);
  }
}
