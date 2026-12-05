import type { GameId } from '@pleey/domain/game';
import { type UserId } from '@pleey/domain/identity';
import type { PartySettings } from '@pleey/domain/party';
import type { ThemeId } from '@pleey/domain/theme';

export interface CreatePartyDto {
  readonly gameId: GameId;
  readonly hostUserId: UserId;
  readonly sessionId: string;
  readonly privatePartyPassword?: string;
  readonly settingsOverride?: Partial<PartySettings>;
  readonly themeIdOverride?: ThemeId | null;
}
