import { execFileSync } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type Server, type Socket } from 'node:net';
import { join } from 'node:path';
import { createServer as createTlsServer } from 'node:tls';

/** A loopback-only SMTP peer for protocol failure tests, with no external recipients. */
export class SmtpServerFixture {
  private server?: Server;
  private readonly sockets = new Set<Socket>();
  private directory?: string;
  readonly events = new EventEmitter();
  readonly messages: string[] = [];
  readonly commands: string[] = [];
  connections = 0;
  certificate?: Buffer;
  port = 0;

  constructor(private readonly behavior: 'accept' | 'reject-recipient' | 'drop-after-data' | 'hold-data' = 'accept') {}

  async open(tls = false): Promise<void> {
    if (tls) {
      const root = join(process.cwd(), '.cache/testing');
      await mkdir(root, { recursive: true });
      this.directory = await mkdtemp(join(root, 'smtp-'));
      const keyPath = join(this.directory, 'synthetic-key.pem');
      const certificatePath = join(this.directory, 'synthetic-cert.pem');
      execFileSync(
        'openssl',
        [
          'req',
          '-x509',
          '-newkey',
          'ec',
          '-pkeyopt',
          'ec_paramgen_curve:prime256v1',
          '-noenc',
          '-keyout',
          keyPath,
          '-out',
          certificatePath,
          '-days',
          '2',
          '-subj',
          '/CN=localhost',
          '-addext',
          'subjectAltName=DNS:localhost,IP:127.0.0.1',
        ],
        { stdio: 'ignore' },
      );
      this.certificate = await readFile(certificatePath);
      this.server = createTlsServer({ cert: this.certificate, key: await readFile(keyPath) }, (socket) =>
        this.accept(socket),
      );
    } else {
      this.server = createServer((socket) => this.accept(socket));
    }
    this.server.listen(0, '127.0.0.1');
    await once(this.server, 'listening');
    const address = this.server.address();
    if (!address || typeof address === 'string') throw new Error('Expected a loopback TCP listener');
    this.port = address.port;
  }

  private accept(socket: Socket): void {
    this.connections++;
    this.sockets.add(socket);
    socket.on('error', () => {});
    socket.once('close', () => {
      this.sockets.delete(socket);
    });
    socket.setEncoding('utf8');
    socket.write('220 localhost SMTP qualification\r\n');
    let buffer = '';
    let content: string[] | undefined;
    socket.on('data', (data) => {
      buffer += data;
      for (let end = buffer.indexOf('\r\n'); end >= 0; end = buffer.indexOf('\r\n')) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (content) {
          if (line !== '.') {
            content.push(line);
            continue;
          }
          this.messages.push(content.join('\r\n'));
          content = undefined;
          this.events.emit('received');
          if (this.behavior === 'drop-after-data') socket.destroy();
          else if (this.behavior !== 'hold-data') socket.write('250 2.0.0 accepted\r\n');
          continue;
        }
        const command = line.split(' ')[0];
        this.commands.push(command);
        if (command === 'EHLO' || command === 'HELO') socket.write('250 localhost\r\n');
        else if (command === 'DATA') {
          content = [];
          socket.write('354 send content\r\n');
        } else if (command === 'RCPT' && this.behavior === 'reject-recipient') socket.write('450 try later\r\n');
        else if (command === 'QUIT') socket.end('221 bye\r\n');
        else socket.write('250 OK\r\n');
      }
    });
  }

  async close(): Promise<void> {
    for (const socket of this.sockets) socket.destroy();
    if (this.server?.listening)
      await new Promise<void>((resolve, reject) => this.server?.close((error) => (error ? reject(error) : resolve())));
    if (this.directory) await rm(this.directory, { recursive: true, force: true });
  }
}
