import type { PartySettings } from '@pleey/domain/party';
import type { ThemeId } from '@pleey/domain/theme';

/**
 * DTO for creating a new organization
 */
export interface CreateOrganizationDto {
  name: string;

  description?: string;

  defaultPartySettings?: PartySettings | null;

  defaultThemeId?: ThemeId | null;
}
