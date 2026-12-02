import { PLAYABLE_CONTENT_DEFAULTS, PLAYABLE_CONTENT_LIMITS } from '@pleey/domain/game';
import type {
  PlayableChoiceOption,
  PlayableManagementItem,
  PlayableManagementItemInput,
} from '../../../../../domains/game/types/shared/management/playable-management';
import type {
  PlayableItemEditorKind,
  PlayableItemEditorState,
  PlayableItemKindConfig,
} from './playable-content-management-types';
import { resolvePlayableItemKindOption } from './playable-item-kind-option';
import { playableOutcomeEditorPolicy } from './playable-outcome-editor-policy';

const defaultOptionTexts = Array.from({ length: PLAYABLE_CONTENT_LIMITS.maxOptions }, () => '');

function resolveDefaultEditorKind(itemKindConfig: PlayableItemKindConfig | undefined): PlayableItemEditorKind {
  return itemKindConfig?.defaultKind ?? null;
}

export function createEmptyPlayableItemEditorState(itemKindConfig?: PlayableItemKindConfig): PlayableItemEditorState {
  return {
    id: null,
    text: '',
    kind: resolveDefaultEditorKind(itemKindConfig),
    timeLimit: String(PLAYABLE_CONTENT_DEFAULTS.timeLimit),
    points: String(PLAYABLE_CONTENT_DEFAULTS.points),
    media: null,
    mediaFile: null,
    clearMedia: false,
    correctPositions: ['0'],
    optionTexts: defaultOptionTexts,
  };
}

export function createPlayableItemEditorStateFromItem(
  item: PlayableManagementItem,
  itemKindConfig?: PlayableItemKindConfig,
): PlayableItemEditorState {
  const sortedOptions = [...item.options].sort((left, right) => left.position - right.position);
  const correctPositions = playableOutcomeEditorPolicy.normalizeCorrectPositions(
    sortedOptions.filter((option) => option.isCorrect).map((option) => String(option.position)),
  );

  return {
    id: item.id,
    text: item.text,
    kind: typeof item.kind === 'string' ? item.kind : resolveDefaultEditorKind(itemKindConfig),
    timeLimit: String(item.timeLimit),
    points: String(item.points),
    media: item.media ?? null,
    mediaFile: null,
    clearMedia: false,
    correctPositions: correctPositions.length > 0 ? correctPositions : ['0'],
    optionTexts: defaultOptionTexts.map(
      (_, index) => sortedOptions.find((option) => option.position === index)?.text ?? '',
    ),
  };
}

function toOptions(
  editorState: PlayableItemEditorState,
  itemKindConfig: PlayableItemKindConfig | undefined,
  t?: (key: string) => string,
): PlayableChoiceOption[] {
  const selectedKindOption = resolvePlayableItemKindOption(itemKindConfig, editorState.kind);

  if (selectedKindOption?.fixedOptions) {
    return selectedKindOption.fixedOptions.map((option, position) => ({
      id: null,
      text: option.text ?? t?.(option.labelKey) ?? null,
      position,
      isCorrect: editorState.correctPositions.includes(String(position)),
    }));
  }

  return editorState.optionTexts
    .map((text, originalPosition) => ({ originalPosition, text: text.trim() }))
    .filter((option) => option.text.length > 0)
    .map((option, position) => ({
      id: null,
      text: option.text,
      position,
      isCorrect: editorState.correctPositions.includes(String(option.originalPosition)),
    }));
}

export function createPlayableItemInput(
  editorState: PlayableItemEditorState,
  itemKindConfig?: PlayableItemKindConfig,
  t?: (key: string) => string,
): PlayableManagementItemInput {
  return {
    text: editorState.text.trim(),
    kind: itemKindConfig ? (editorState.kind ?? itemKindConfig.defaultKind) : undefined,
    timeLimit: Number.parseInt(editorState.timeLimit, 10),
    points: Number.parseInt(editorState.points, 10),
    mediaFile: editorState.mediaFile,
    clearMedia: editorState.clearMedia ? true : undefined,
    options: toOptions(editorState, itemKindConfig, t),
  };
}
