import { Inject, Injectable } from '@nestjs/common';
import { IMPORT_SUBMISSION_ERROR_DEFINITIONS } from '@pleey/backend-games/domain';
import { ImportSubmissionErrorCode } from '@pleey/domain/processing';
import { I18nService } from 'nestjs-i18n';
import { AbstractErrorTranslationService } from '../../../shared/error-handling/abstract-error-translation.service.js';
@Injectable()
export class ImportErrorTranslationService extends AbstractErrorTranslationService<ImportSubmissionErrorCode> {
  constructor(@Inject(I18nService) i18n: I18nService) {
    super(
      i18n,
      Object.values(ImportSubmissionErrorCode),
      Object.fromEntries(
        Object.values(ImportSubmissionErrorCode).map((code) => [
          code,
          IMPORT_SUBMISSION_ERROR_DEFINITIONS[code].messageKey,
        ]),
      ) as Record<ImportSubmissionErrorCode, string>,
    );
  }
}
