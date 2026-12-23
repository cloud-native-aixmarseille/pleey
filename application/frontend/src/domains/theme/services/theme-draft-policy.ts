import { CURATED_THEME_IDS } from '@pleey/domain/theme';
import type { ThemeDraft } from '../entities/theme-draft';

const MAX_DRAFT_AGE = 7 * 24 * 60 * 60 * 1000;
const MAX_DRAFTS = 20;

export class ThemeDraftPolicy {
  keepRecent(entries: Record<string, ThemeDraft>): Record<string, ThemeDraft> {
    return Object.fromEntries(
      Object.entries(entries)
        .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
        .slice(0, MAX_DRAFTS),
    );
  }
  isDraft(value: unknown, now: number): value is ThemeDraft {
    if (!value || typeof value !== 'object') return false;
    const draft = value as Partial<ThemeDraft>;
    const document = draft.document;
    if (
      !document ||
      document.schemaVersion !== 1 ||
      !CURATED_THEME_IDS.includes(document.baseThemeId) ||
      typeof document.name !== 'string' ||
      document.name.length > 80 ||
      typeof draft.updatedAt !== 'number' ||
      draft.updatedAt > now ||
      now - draft.updatedAt > MAX_DRAFT_AGE ||
      (draft.sourceRevision !== null && (!Number.isInteger(draft.sourceRevision) || (draft.sourceRevision ?? 0) < 1))
    )
      return false;
    if (!document.overrides || typeof document.overrides !== 'object' || Array.isArray(document.overrides))
      return false;
    for (const [group, fields] of Object.entries(document.overrides)) {
      if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return false;
      if (group === 'semantic') {
        if (
          Object.entries(fields).some(
            ([scheme, palette]) =>
              !['light', 'dark'].includes(scheme) ||
              !palette ||
              typeof palette !== 'object' ||
              Object.entries(palette).some(
                ([key, tokens]) => !['surface', 'text', 'border'].includes(key) || !this.stringFields(tokens),
              ),
          )
        )
          return false;
      } else if (group === 'colorScales') {
        if (
          Object.entries(fields).some(
            ([key, scale]) =>
              !['accent', 'highlight', 'success'].includes(key) ||
              !Array.isArray(scale) ||
              scale.length !== 10 ||
              scale.some((color) => typeof color !== 'string' || color.length > 160),
          )
        )
          return false;
      } else if (!['radius', 'spacing', 'motion', 'typography', 'assets'].includes(group) || !this.stringFields(fields))
        return false;
    }
    return true;
  }

  private stringFields(value: unknown): boolean {
    return (
      !!value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.values(value).every((field) => field === null || (typeof field === 'string' && field.length <= 160))
    );
  }
}
