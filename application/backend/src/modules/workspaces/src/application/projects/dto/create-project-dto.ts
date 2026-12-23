import type { PartySettings } from '@pleey/domain/party';
import type { ThemeId } from '@pleey/domain/theme';

export interface CreateProjectDto {
  name: string;

  description?: string;

  defaultPartySettings?: PartySettings | null;

  defaultThemeId?: ThemeId | null;
}
