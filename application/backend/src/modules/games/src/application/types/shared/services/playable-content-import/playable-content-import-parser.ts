import { Injectable } from '@nestjs/common';
import { PLAYABLE_CONTENT_DEFAULTS, PlayableContentValuePolicy, type SelectableOptionInput } from '@pleey/domain/game';
import { PlayableContentImportEmptyFileError } from '../../../../../domain/types/shared/errors/playable-content-import-empty-file.error.js';
import { PlayableContentImportInvalidFileError } from '../../../../../domain/types/shared/errors/playable-content-import-invalid-file.error.js';
import {
  type PlayableImportItemDefinition,
  PlayableImportItemKind,
  type RawImportItem,
  type RawImportOption,
  TRUE_FALSE_OPTION_TEXTS,
} from './import-parser.types.js';
import type { PlayableContentImportSource } from './import-source.js';
import { PlayableContentImportParserContainer } from './playable-content-import-parser-container.js';
import { TrueFalseImportValueParser } from './true-false-import-value-parser.js';

export { PlayableContentImportParserErrorCode } from '../../../../../domain/types/shared/errors/import-parser.error.js';

@Injectable()
export class PlayableContentImportParser {
  constructor(
    private readonly parserContainer: PlayableContentImportParserContainer,
    private readonly trueFalseValues: TrueFalseImportValueParser,
    private readonly valuePolicy: PlayableContentValuePolicy,
  ) {}

  async parse(source: PlayableContentImportSource): Promise<PlayableImportItemDefinition[]> {
    const items = await this.parserContainer.parse(source);

    if (items.length === 0) {
      throw new PlayableContentImportEmptyFileError({ fileName: source.fileName });
    }

    return items.map((item, itemIndex) => this.toItemDefinition(item, source.fileName, itemIndex));
  }

  private toItemDefinition(item: RawImportItem, fileName: string, itemIndex: number): PlayableImportItemDefinition {
    const timeLimit = item.timeLimit === undefined ? PLAYABLE_CONTENT_DEFAULTS.timeLimit : item.timeLimit;
    const points = item.points === undefined ? PLAYABLE_CONTENT_DEFAULTS.points : item.points;
    if (!this.valuePolicy.isValidTimeLimit(timeLimit) || !this.valuePolicy.isValidPoints(points)) {
      throw new PlayableContentImportInvalidFileError({ fileName, itemIndex, reason: 'invalidAuthoredValues' });
    }
    const text = item.text.trim();

    if (text.length === 0) {
      throw new PlayableContentImportInvalidFileError({
        fileName,
        itemIndex,
        reason: 'itemTextEmpty',
      });
    }

    const normalizedOptions = item.options
      .map((option) => ({ ...option, text: option.text.trim() }))
      .filter((option) => option.text.length > 0);

    const kind = item.kind ?? this.trueFalseValues.inferKind(normalizedOptions.map((option) => option.text));

    if (normalizedOptions.length < 2) {
      throw new PlayableContentImportInvalidFileError({
        fileName,
        itemIndex,
        optionCount: normalizedOptions.length,
        reason: 'insufficientOptions',
      });
    }

    const options =
      kind === PlayableImportItemKind.TRUE_FALSE
        ? this.normalizeTrueFalseOptions(normalizedOptions, fileName, itemIndex)
        : normalizedOptions.map((option, index) => ({
            isCorrect: option.isCorrect,
            position: index,
            text: option.text,
          }));

    if (!options.some((option) => option.isCorrect)) {
      throw new PlayableContentImportInvalidFileError({
        fileName,
        itemIndex,
        reason: 'missingCorrectOption',
      });
    }

    return {
      kind,
      options,
      points,
      text,
      timeLimit,
    };
  }

  private normalizeTrueFalseOptions(
    options: readonly RawImportOption[],
    fileName: string,
    itemIndex: number,
  ): readonly SelectableOptionInput[] {
    const values = options.map((option) => this.trueFalseValues.parseLabel(option.text));
    const trueIndex = values.indexOf(true);
    const falseIndex = values.indexOf(false);

    if (options.length !== 2 || trueIndex === -1 || falseIndex === -1) {
      throw new PlayableContentImportInvalidFileError({
        fileName,
        itemIndex,
        optionTexts: options.map((option) => option.text),
        reason: 'invalidTrueFalseOptions',
      });
    }

    return TRUE_FALSE_OPTION_TEXTS.map((text, position) => ({
      isCorrect: options[this.trueFalseValues.parseLabel(text) === true ? trueIndex : falseIndex]?.isCorrect ?? false,
      position,
      text,
    }));
  }
}
