import { Injectable } from '@nestjs/common';
import {
  type QuizQuestionType,
  QuizQuestionType as QuizQuestionTypeEnum,
} from '../../../../domain/types/quiz/entities/quiz-question.js';
import { QuizErrorCode } from '../../../../domain/types/quiz/enums/quiz-error-code.enum.js';
import {
  QuizImportEmptyFileError,
  QuizImportInvalidFileError,
  QuizImportUnsupportedFormatError,
} from '../../../../domain/types/quiz/errors/index.js';
import type { QuizQuestionCreationData } from '../../../../domain/types/quiz/ports/quiz-question.repository.js';
import { SelectableOptionPolicy } from '../../../../domain/types/shared/services/selectable-option-policy.js';
import type { PlayableContentImportSource } from '../../shared/services/playable-content-import/import-source.js';
import {
  PlayableContentImportParser,
  PlayableContentImportParserErrorCode,
} from '../../shared/services/playable-content-import/playable-content-import-parser.js';

@Injectable()
export class QuizImportQuestionMapper {
  constructor(
    private readonly parser: PlayableContentImportParser,
    private readonly optionPolicy: SelectableOptionPolicy,
  ) {}

  async map(source: PlayableContentImportSource): Promise<readonly QuizQuestionCreationData[]> {
    const importedItems = await this.parse(source);

    return importedItems.map((item) => {
      const questionType = this.resolveQuestionType(item.kind);
      const answers = this.optionPolicy.normalize(item.options);

      if (questionType === QuizQuestionTypeEnum.TrueFalse) {
        this.optionPolicy.assertTrueFalseOptions(answers, {
          emptyOptionText: QuizErrorCode.CORRECT_ANSWER_OPTION_EMPTY,
          invalidCorrectOption: QuizErrorCode.INVALID_CORRECT_ANSWER,
        });
      } else {
        this.optionPolicy.assertMultipleChoiceOptions(answers, {
          emptyOptionText: QuizErrorCode.CORRECT_ANSWER_OPTION_EMPTY,
          invalidCorrectOption: QuizErrorCode.INVALID_CORRECT_ANSWER,
        });
      }

      return {
        answers,
        points: item.points,
        questionText: item.text,
        timeLimit: item.timeLimit,
        type: questionType,
      };
    });
  }

  private async parse(source: PlayableContentImportSource) {
    try {
      return await this.parser.parse(source);
    } catch (error) {
      if (!(error instanceof Error)) {
        throw error;
      }

      const context = {
        fileName: source.fileName,
        parserErrorCode: error.message,
      };

      if (error.message === PlayableContentImportParserErrorCode.EMPTY_FILE) {
        throw new QuizImportEmptyFileError(context);
      }

      if (error.message === PlayableContentImportParserErrorCode.UNSUPPORTED_FORMAT) {
        throw new QuizImportUnsupportedFormatError(context);
      }

      if (error.message === PlayableContentImportParserErrorCode.INVALID_FILE) {
        throw new QuizImportInvalidFileError(context);
      }

      throw error;
    }
  }

  private resolveQuestionType(kind: 'multiple' | 'truefalse'): QuizQuestionType {
    return kind === 'truefalse' ? QuizQuestionTypeEnum.TrueFalse : QuizQuestionTypeEnum.Multiple;
  }
}
