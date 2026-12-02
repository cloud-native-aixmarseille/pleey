import { Inject, Injectable } from '@nestjs/common';
import { type OrganizationId } from '@pleey/domain/organization';
import type { ThemeDocument } from '@pleey/domain/theme';
import { CURATED_THEME_IDS, DEFAULT_THEME_ID, type ThemeId } from '@pleey/domain/theme';
import { CURATED_THEME_DOCUMENTS } from '../../domain/entities/curated-theme-documents.js';
import { ThemeError, ThemeErrorCode } from '../../domain/errors/theme-error.js';
import { ThemeRepository } from '../../domain/ports/theme-repository.js';

interface ResolveThemeSelectionInput {
  readonly organizationDefaultThemeId?: ThemeId | null;
  readonly projectDefaultThemeId?: ThemeId | null;
  readonly themeIdOverride?: ThemeId | null;
}

@Injectable()
export class ThemeSelectionService {
  constructor(@Inject(ThemeRepository) private readonly repository: ThemeRepository) {}

  async resolve(organizationId: OrganizationId, selection: ResolveThemeSelectionInput): Promise<ThemeDocument> {
    const themeId =
      selection.themeIdOverride ??
      selection.projectDefaultThemeId ??
      selection.organizationDefaultThemeId ??
      DEFAULT_THEME_ID;
    const curatedThemeId = CURATED_THEME_IDS.find((id) => id === themeId);
    if (curatedThemeId !== undefined) return CURATED_THEME_DOCUMENTS[curatedThemeId];
    const theme = await this.repository.findById(organizationId, themeId);
    if (!theme) throw new ThemeError(ThemeErrorCode.INVALID_SELECTION, { organizationId, themeId });
    return theme.document;
  }
}
