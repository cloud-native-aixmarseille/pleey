import { open } from 'node:fs/promises';
import { type AccountAdministrationResult, AccountAdministrationResultKind } from '@pleey/backend-identity/application';

export async function readPasswordFile(path: string): Promise<string> {
  const file = await open(path, 'r');
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size < 1 || stat.size > 1024 || (stat.mode & 0o077) !== 0)
      throw new Error('PROTECTED_PASSWORD_FILE_REQUIRED');
    const password = (await file.readFile('utf8')).replace(/\r?\n$/, '');
    if (!password || password.includes('\r') || password.includes('\n') || password.includes(String.fromCharCode(0)))
      throw new Error('INVALID_PASSWORD_FILE');
    return password;
  } finally {
    await file.close();
  }
}

export async function saveRecoveryFile(
  path: string,
  result: AccountAdministrationResult & { kind: AccountAdministrationResultKind.RECOVERY },
): Promise<void> {
  const file = await open(path, 'wx', 0o600);
  try {
    await file.writeFile(
      `${JSON.stringify({ url: result.url, expiresAt: result.expiresAt.toISOString() }, null, 2)}\n`,
    );
    await file.sync();
  } finally {
    await file.close();
  }
}
