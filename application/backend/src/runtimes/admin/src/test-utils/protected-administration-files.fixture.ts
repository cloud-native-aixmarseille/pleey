import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export class ProtectedAdministrationFilesFixture {
  directory!: string;
  password!: string;
  recovery!: string;
  async open() {
    this.directory = await mkdtemp(join(tmpdir(), 'pleey-admin-'));
    this.password = join(this.directory, 'password');
    this.recovery = join(this.directory, 'recovery');
    await writeFile(this.password, ' Synthetic-password \n', { mode: 0o600 });
    return this;
  }
  async exposePassword() {
    await chmod(this.password, 0o644);
  }
  close() {
    return this.directory ? rm(this.directory, { recursive: true, force: true }) : Promise.resolve();
  }
}
