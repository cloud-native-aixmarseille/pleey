import { Injectable } from '@nestjs/common';
import { PlayableContentImportInvalidFileError } from '../../../../../domain/types/shared/errors/playable-content-import-invalid-file.error.js';
import { AbstractPlayableContentImportFormatParser } from './abstract-playable-content-import-format-parser.js';
import type { PlayableContentImportFormatParser } from './import-format-parser.js';
import type { JsonItemRecord, JsonOptionRecord, RawImportItem, RawImportOption } from './import-parser.types.js';
import { PlayableImportFormat } from './import-parser.types.js';
import type { PlayableContentImportSource } from './import-source.js';

@Injectable()
export class JsonPlayableContentImportFormatParser
  extends AbstractPlayableContentImportFormatParser
  implements PlayableContentImportFormatParser
{
  readonly format = PlayableImportFormat.JSON;

  async canParse(source: PlayableContentImportSource): Promise<boolean> {
    const supportFromFileName = this.resolveSupportFromFileName(source.fileName, ['.json']);

    if (supportFromFileName !== null) {
      return supportFromFileName;
    }

    const content = (await source.readAll()).trim();

    return content.startsWith('{') || content.startsWith('[');
  }

  async parse(source: PlayableContentImportSource): Promise<readonly RawImportItem[]> {
    const content = (await source.readAll()).trim();

    if (content.length === 0) {
      return [];
    }

    let parsed: unknown;

    try {
      parsed = JSON.parse(content) as unknown;
    } catch {
      throw new PlayableContentImportInvalidFileError({
        fileName: source.fileName,
        reason: 'invalidJsonSyntax',
      });
    }

    const itemRecords = Array.isArray(parsed)
      ? parsed
      : this.isRecord(parsed)
        ? Array.isArray(parsed.items)
          ? parsed.items
          : Array.isArray(parsed.questions)
            ? parsed.questions
            : Array.isArray(parsed.prompts)
              ? parsed.prompts
              : null
        : null;

    if (!itemRecords) {
      throw new PlayableContentImportInvalidFileError({
        fileName: source.fileName,
        reason: 'missingItemsArray',
      });
    }

    return itemRecords.map((record, itemIndex) => this.parseItem(record, source.fileName, itemIndex));
  }

  private parseItem(record: unknown, fileName: string, itemIndex: number): RawImportItem {
    if (!this.isRecord(record)) {
      throw new PlayableContentImportInvalidFileError({
        fileName,
        itemIndex,
        reason: 'itemIsNotObject',
      });
    }

    if (record.type !== undefined && typeof record.type !== 'string') {
      throw new PlayableContentImportInvalidFileError({ fileName, itemIndex, reason: 'invalidItemKind' });
    }
    const item = record as JsonItemRecord;
    const options = item.answers ?? item.options;

    if (!Array.isArray(options)) {
      throw new PlayableContentImportInvalidFileError({
        fileName,
        itemIndex,
        reason: 'missingOptionsArray',
      });
    }

    return {
      kind: this.normalizeKind(item.type),
      options: options.map((option, optionIndex) => this.parseOption(option, fileName, itemIndex, optionIndex)),
      points: item.points,
      text: this.resolveItemText(item, fileName, itemIndex),
      timeLimit: item.timeLimit,
    };
  }

  private parseOption(
    option: JsonOptionRecord,
    fileName: string,
    itemIndex: number,
    optionIndex: number,
  ): RawImportOption {
    if (typeof option === 'string') {
      return {
        isCorrect: false,
        text: option,
      };
    }

    if (!this.isRecord(option)) {
      throw new PlayableContentImportInvalidFileError({
        fileName,
        itemIndex,
        optionIndex,
        reason: 'optionIsNotObject',
      });
    }

    const text = option.text ?? option.label ?? option.answer;

    if (typeof text !== 'string') {
      throw new PlayableContentImportInvalidFileError({
        fileName,
        itemIndex,
        optionIndex,
        reason: 'optionTextMissing',
      });
    }

    return {
      isCorrect: option.isCorrect === true || option.correct === true,
      text,
    };
  }

  private resolveItemText(item: JsonItemRecord, fileName: string, itemIndex: number): string {
    const text = item.questionText ?? item.question ?? item.promptText ?? item.prompt ?? item.text;

    if (typeof text !== 'string') {
      throw new PlayableContentImportInvalidFileError({
        fileName,
        itemIndex,
        reason: 'itemTextMissing',
      });
    }

    return text;
  }
  private isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null;
  }
}
