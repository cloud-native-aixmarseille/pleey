import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** Execute the installed package's declared binary; no package download or shell is involved. */
export function bundledAuthCli(): string {
  const directory = dirname(dirname(require.resolve('auth/api')));
  const metadata = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')) as {
    name?: string;
    bin?: { auth?: string };
  };
  if (metadata.name !== 'auth' || typeof metadata.bin?.auth !== 'string') throw new Error('BUNDLED_AUTH_CLI_MISSING');
  return join(directory, metadata.bin.auth);
}
