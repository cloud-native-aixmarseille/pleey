import type { GameTypeId } from '@pleey/domain/game';
import type { PlayableContentManagementGateway } from '../../../../../application/game/types/shared/gateways/playable-management.gateway';
import type { PlayableMedia } from '../../../../../domains/game/types/shared/management/playable-management';
export type PlayableItemEditorKind = string | null;
interface PlayableItemKindFixedOption {
  readonly booleanValue?: boolean;
  readonly labelKey: string;
  readonly text: string | null;
}
export interface PlayableItemKindOption<TKind extends string = string> {
  readonly correctSelectionMode: 'multiple' | 'single';
  readonly fixedOptions?: readonly PlayableItemKindFixedOption[];
  readonly labelKey: string;
  readonly value: TKind;
}
export interface PlayableItemKindConfig<TKind extends string = string> {
  readonly defaultKind: TKind;
  readonly options: readonly PlayableItemKindOption<TKind>[];
}
export interface PlayableContentManagementScreenProps {
  readonly allowMedia?: boolean;
  readonly gameTypeId: GameTypeId;
  readonly gateway: PlayableContentManagementGateway;
  readonly itemKindConfig?: PlayableItemKindConfig;
  readonly translationRoot: string;
}
export interface ManagementGameTypeIdParser {
  parseOrNull(value: unknown): GameTypeId | null;
}
export interface PlayableItemEditorState {
  readonly id: string | null;
  readonly text: string;
  readonly kind: PlayableItemEditorKind;
  readonly timeLimit: string;
  readonly points: string;
  readonly media: PlayableMedia | null;
  readonly mediaFile: File | null;
  readonly clearMedia: boolean;
  readonly correctPositions: readonly string[];
  readonly optionTexts: readonly string[];
}
