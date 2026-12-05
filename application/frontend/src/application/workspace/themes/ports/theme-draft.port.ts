import type { ThemeDraft, ThemeDraftScope } from '../../../../domains/theme/entities/theme-draft';

export interface ThemeDraftPort {
  read(scope: ThemeDraftScope): ThemeDraft | null;
  write(scope: ThemeDraftScope, draft: ThemeDraft): boolean;
  remove(scope: ThemeDraftScope): void;
}

export const ThemeDraftPortToken = Symbol('ThemeDraftPort');
