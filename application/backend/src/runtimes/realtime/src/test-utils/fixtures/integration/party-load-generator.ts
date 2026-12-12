import { type ChildProcess, fork } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { AppEnvironment } from '@pleey/backend-configuration';

/** Separate event loops prevent client patch decoding from consuming the server's measured budget. */
export class PartyLoadGenerator {
  private readonly child: ChildProcess = fork(join(__dirname, 'party-load-client.mjs'), {
    execArgv: [],
    env: { NODE_ENV: 'test', NODE_EXTRA_CA_CERTS: new AppEnvironment().getOptionalString('NODE_EXTRA_CA_CERTS') },
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  });

  async request<T>(message: object, expectedType: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const dispose = () => {
        clearTimeout(timeout);
        this.child.off('message', received);
        this.child.off('exit', exited);
        this.child.off('error', failed);
      };
      const failed = (error: Error) => {
        dispose();
        reject(error);
      };
      const exited = () => failed(new Error('Load generator exited before completing its request'));
      const received = (reply: unknown) => {
        if (!reply || typeof reply !== 'object' || !('type' in reply)) return;
        if (reply.type === 'failed') {
          failed(new Error('message' in reply ? String(reply.message) : 'Load generator failed'));
          return;
        }
        if (reply.type === expectedType) {
          dispose();
          resolve(reply as T);
        }
      };
      const timeout = setTimeout(() => failed(new Error('Load generator exceeded its operation timeout')), 45_000);
      this.child.on('message', received);
      this.child.once('exit', exited);
      this.child.once('error', failed);
      this.child.send(message, (error) => {
        if (error) failed(error);
      });
    });
  }

  async close() {
    if (this.child.exitCode !== null || this.child.signalCode !== null) return;
    const exited = once(this.child, 'exit');
    const deadline = setTimeout(() => this.child.kill('SIGKILL'), 5000);
    try {
      if (this.child.connected) await this.request({ type: 'close' }, 'closed').catch(() => this.child.kill('SIGTERM'));
      else this.child.kill('SIGTERM');
      await exited;
    } finally {
      clearTimeout(deadline);
    }
  }
}
