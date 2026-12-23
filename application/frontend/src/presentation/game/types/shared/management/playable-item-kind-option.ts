import type {
  PlayableItemEditorKind,
  PlayableItemKindConfig,
  PlayableItemKindOption,
} from './playable-content-management-types';
export function resolvePlayableItemKindOption(
  itemKindConfig: PlayableItemKindConfig | undefined,
  kind: PlayableItemEditorKind,
): PlayableItemKindOption | null {
  if (!itemKindConfig || kind === null) {
    return null;
  }

  return itemKindConfig.options.find((option) => option.value === kind) ?? null;
}
