import { Inject, Injectable } from '@nestjs/common';
import {
  MEDIA_ERROR_DEFINITIONS,
  MEDIA_PROCESSING_ERROR_DEFINITIONS,
  MediaErrorCode,
} from '@pleey/backend-media/contracts';
import { MediaProcessingErrorCode } from '@pleey/domain/media';
import { I18nService } from 'nestjs-i18n';
import { AbstractErrorTranslationService } from '../../../shared/error-handling/abstract-error-translation.service.js';

const mediaTranslationKeys = Object.fromEntries(
  Object.values(MediaErrorCode).map((code) => [code, MEDIA_ERROR_DEFINITIONS[code].messageKey]),
) as Record<MediaErrorCode, string>;

@Injectable()
export class MediaErrorTranslationService extends AbstractErrorTranslationService<
  MediaErrorCode | MediaProcessingErrorCode
> {
  constructor(@Inject(I18nService) i18n: I18nService) {
    super(i18n, [...Object.values(MediaErrorCode), ...Object.values(MediaProcessingErrorCode)], {
      ...mediaTranslationKeys,
      ...Object.fromEntries(
        Object.values(MEDIA_PROCESSING_ERROR_DEFINITIONS).map(({ code, messageKey }) => [code, messageKey]),
      ),
    } as Record<MediaErrorCode | MediaProcessingErrorCode, string>);
  }
}
