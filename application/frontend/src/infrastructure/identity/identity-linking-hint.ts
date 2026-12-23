import { injectable } from 'inversify';

/** An optional, non-secret recovery hint. The server still requires the source cookie. */
@injectable()
export class IdentityLinkingHint {
  private readonly key = 'pleey.identity-link-intent.v1';
  read(sessionId: string): string | null {
    try {
      const value: unknown = JSON.parse(sessionStorage.getItem(this.key) ?? 'null');
      if (
        !value ||
        typeof value !== 'object' ||
        !('sessionId' in value) ||
        value.sessionId !== sessionId ||
        !('intentId' in value) ||
        typeof value.intentId !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(value.intentId)
      )
        return null;
      return value.intentId;
    } catch {
      return null;
    }
  }
  write(sessionId: string, intentId: string): void {
    try {
      sessionStorage.setItem(this.key, JSON.stringify({ sessionId, intentId }));
    } catch {
      /* The active workflow remains usable when optional browser storage is unavailable. */
    }
  }
  clear(): void {
    try {
      sessionStorage.removeItem(this.key);
    } catch {
      /* Optional hint only. */
    }
  }
}
