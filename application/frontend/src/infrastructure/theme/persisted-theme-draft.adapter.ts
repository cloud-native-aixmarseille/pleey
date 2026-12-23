import { inject, injectable } from 'inversify';
import type { ThemeDraftPort } from '../../application/workspace/themes/ports/theme-draft.port';
import { type StoragePort, StoragePortToken } from '../../domains/shared/ports/storage.port';
import { StorageKey } from '../../domains/shared/value-objects/storage-key';
import type { ThemeDraft, ThemeDraftScope } from '../../domains/theme/entities/theme-draft';
import { ThemeDraftPolicy } from '../../domains/theme/services/theme-draft-policy';

@injectable()
export class PersistedThemeDraftAdapter implements ThemeDraftPort {
  constructor(
    @inject(StoragePortToken) private readonly storage: StoragePort,
    @inject(ThemeDraftPolicy) private readonly policy: ThemeDraftPolicy,
  ) {}

  read(scope: ThemeDraftScope): ThemeDraft | null {
    return this.entries()[this.key(scope)] ?? null;
  }

  write(scope: ThemeDraftScope, draft: ThemeDraft): boolean {
    try {
      const entries = { ...this.entries(), [this.key(scope)]: draft };
      const recent = this.policy.keepRecent(entries);
      this.storage.setItem(StorageKey.THEME_DRAFTS, JSON.stringify(recent));
      return true;
    } catch {
      return false;
    }
  }

  remove(scope: ThemeDraftScope): void {
    try {
      const entries = this.entries();
      delete entries[this.key(scope)];
      if (Object.keys(entries).length) this.storage.setItem(StorageKey.THEME_DRAFTS, JSON.stringify(entries));
      else this.storage.removeItem(StorageKey.THEME_DRAFTS);
    } catch {
      // Draft recovery is optional when browser storage is unavailable.
    }
  }

  private entries(): Record<string, ThemeDraft> {
    try {
      const raw = this.storage.getItem(StorageKey.THEME_DRAFTS);
      if (!raw || raw.length > 1_000_000) return {};
      const entries: unknown = JSON.parse(raw);
      if (!entries || typeof entries !== 'object' || Array.isArray(entries)) return {};
      return Object.fromEntries(Object.entries(entries).filter(([, draft]) => this.policy.isDraft(draft, Date.now())));
    } catch {
      return {};
    }
  }

  private key(scope: ThemeDraftScope): string {
    return JSON.stringify([scope.userId, scope.organizationId, scope.themeId, 1]);
  }
}
