import { readFile, stat } from 'node:fs/promises';
import { AccountAdministrationResultKind } from '@pleey/backend-identity/application';
import { describe, expect, it } from 'vitest';
import { parseAdministrationCommand } from './administration-command.js';
import { readPasswordFile, saveRecoveryFile } from './protected-files.js';
import { ProtectedAdministrationFilesFixture } from './test-utils/protected-administration-files.fixture.js';

describe('Protected administrator command input and output', () => {
  it('rejects exposed credential files and password arguments while preserving password whitespace', async () => {
    const fixture = new ProtectedAdministrationFilesFixture();
    // Arrange + Act + Assert: exercise the native boundary and always release the fixture.
    try {
      await fixture.open();
      expect(await readPasswordFile(fixture.password)).toBe(' Synthetic-password ');
      await expect(parseAdministrationCommand(['list', '--password', 'not-an-accepted-argument'])).rejects.toThrow();
      await fixture.exposePassword();
      await expect(readPasswordFile(fixture.password)).rejects.toThrow('PROTECTED_PASSWORD_FILE_REQUIRED');
    } finally {
      await fixture.close();
    }
  });

  it('writes private recovery output without overwriting an existing file', async () => {
    const fixture = new ProtectedAdministrationFilesFixture();
    // Arrange + Act + Assert: exercise the native boundary and always release the fixture.
    try {
      await fixture.open();
      const result = {
        kind: AccountAdministrationResultKind.RECOVERY as const,
        url: 'https://pleey.example/identity/reset-password#token=synthetic-proof',
        expiresAt: new Date('2026-12-03T12:00:00Z'),
      };
      await saveRecoveryFile(fixture.recovery, result);
      expect((await stat(fixture.recovery)).mode & 0o777).toBe(0o600);
      expect(JSON.parse(await readFile(fixture.recovery, 'utf8'))).toEqual({
        url: result.url,
        expiresAt: result.expiresAt.toISOString(),
      });
      await expect(
        saveRecoveryFile(fixture.recovery, { ...result, url: 'https://other.example' }),
      ).rejects.toMatchObject({ code: 'EEXIST' });
      expect(JSON.parse(await readFile(fixture.recovery, 'utf8')).url).toBe(result.url);
    } finally {
      await fixture.close();
    }
  });
});
