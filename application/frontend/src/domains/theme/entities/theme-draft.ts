import type { ThemeDocument } from '@pleey/domain/theme';

export interface ThemeDraftScope {
  readonly userId: string;
  readonly organizationId: string;
  readonly themeId: string;
}

export interface ThemeDraft {
  readonly document: ThemeDocument;
  readonly sourceRevision: number | null;
  readonly updatedAt: number;
}
