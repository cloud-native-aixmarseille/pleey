import { Inject, Injectable } from '@nestjs/common';
import { Media, type MediaUploadSource } from '@pleey/backend-media/contracts';
import { QuizQuestionMediaPolicy } from '../../../../domain/types/quiz/services/quiz-question-media-policy.js';

@Injectable()
export class QuizQuestionMediaPreparationService {
  constructor(@Inject(QuizQuestionMediaPolicy) private readonly policy: QuizQuestionMediaPolicy) {}

  async prepare(source: MediaUploadSource | null | undefined): Promise<Media | null | undefined> {
    if (source == null) return source;

    const upload = await source.open(this.policy.maxFileSizeBytes);
    this.policy.assertMimeType(upload.mimeType, upload.fileName);

    const content = await upload.readContent();
    this.policy.assertContentSize(content.byteLength, upload.fileName, upload.mimeType);

    return new Media(null, upload.mimeType, content);
  }
}
