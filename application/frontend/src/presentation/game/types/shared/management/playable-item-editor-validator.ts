import { PLAYABLE_CONTENT_LIMITS, PlayableContentValuePolicy } from '@pleey/domain/game';
import { inject, injectable } from 'inversify';
import { type PlayableItemEditorState, type PlayableItemKindConfig } from './playable-content-management-types.js';
import { resolvePlayableItemKindOption } from './playable-item-kind-option.js';

export type PlayableManagementValidationIssueCode =
  | 'missingText'
  | 'missingOutcome'
  | 'missingCorrectOption'
  | 'invalidTimeLimit'
  | 'invalidPoints';

export interface PlayableManagementValidationIssue {
  readonly code: PlayableManagementValidationIssueCode;
}

@injectable()
export class PlayableItemEditorValidator {
  constructor(@inject(PlayableContentValuePolicy) private readonly values: PlayableContentValuePolicy) {}
  validate(
    editorState: PlayableItemEditorState,
    itemKindConfig?: PlayableItemKindConfig,
  ): readonly PlayableManagementValidationIssue[] {
    const issues: PlayableManagementValidationIssue[] = [];
    const selectedKindOption = resolvePlayableItemKindOption(itemKindConfig, editorState.kind);
    const hasFixedOptions = selectedKindOption?.fixedOptions !== undefined;

    if (editorState.text.trim().length === 0) {
      issues.push({ code: 'missingText' });
    }

    if (!hasFixedOptions) {
      const completeOutcomes = editorState.optionTexts.filter((option) => option.trim().length > 0);
      if (completeOutcomes.length < PLAYABLE_CONTENT_LIMITS.minOptions) {
        issues.push({ code: 'missingOutcome' });
      }

      const hasCorrectOutcome = editorState.optionTexts.some(
        (option, index) => option.trim().length > 0 && editorState.correctPositions.includes(String(index)),
      );

      if (!hasCorrectOutcome) {
        issues.push({ code: 'missingCorrectOption' });
      }
    }

    if (selectedKindOption?.correctSelectionMode === 'single' && editorState.correctPositions.length !== 1) {
      issues.push({ code: 'missingCorrectOption' });
    }

    if (
      editorState.timeLimit !== null &&
      (!/^\d+$/u.test(editorState.timeLimit) || !this.values.isValidTimeLimit(Number(editorState.timeLimit)))
    ) {
      issues.push({ code: 'invalidTimeLimit' });
    }

    if (!/^\d+$/u.test(editorState.points) || !this.values.isValidPoints(Number(editorState.points))) {
      issues.push({ code: 'invalidPoints' });
    }

    return issues;
  }

  isReady(editorState: PlayableItemEditorState, itemKindConfig?: PlayableItemKindConfig): boolean {
    return this.validate(editorState, itemKindConfig).length === 0;
  }
}
