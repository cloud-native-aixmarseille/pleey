import { type DomainErrorDefinition } from '@pleey/backend-primitives/errors';

export enum MediaErrorCode {
  MEDIA_NOT_FOUND = 'MEDIA_NOT_FOUND',
  INVALID_MEDIA = 'INVALID_MEDIA',
  MEDIA_UNAVAILABLE = 'MEDIA_UNAVAILABLE',
}

export const MEDIA_ERROR_DEFINITIONS: Readonly<Record<MediaErrorCode, DomainErrorDefinition<MediaErrorCode>>> = {
  [MediaErrorCode.MEDIA_NOT_FOUND]: { code: MediaErrorCode.MEDIA_NOT_FOUND, messageKey: 'media.errors.unavailable' },
  [MediaErrorCode.INVALID_MEDIA]: { code: MediaErrorCode.INVALID_MEDIA, messageKey: 'media.errors.invalidMedia' },
  [MediaErrorCode.MEDIA_UNAVAILABLE]: {
    code: MediaErrorCode.MEDIA_UNAVAILABLE,
    messageKey: 'media.errors.unavailable',
  },
};
