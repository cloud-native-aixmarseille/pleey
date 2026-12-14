import { type ChildProcess, execFile, fork } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { Client } from '@colyseus/sdk';
import { AppEnvironment, type FleetControlConnectionConfiguration } from '@pleey/backend-configuration';
import type {
  CoordinationStart,
  PartyTransfer,
  WorkerInstance,
  WorkerRoomDemand,
} from '@pleey/backend-parties/lifecycle';

export interface ProcessObservation {
  readonly installationId: string;
  readonly workerInstanceId: string;
  readonly processId: string;
  readonly publicAddress: string;
  readonly releaseId: string;
  readonly worker: WorkerInstance | null;
  readonly statistics: {
    readonly parties: number;
    readonly connections: number;
    readonly rooms: readonly WorkerRoomDemand[];
    readonly maximumParties: number;
    readonly maximumConnections: number;
    readonly available: boolean;
  };
}

export class DistributedRealtimeProcess {
  private child?: ChildProcess;
  private diagnostics = '';
  private routed = false;
  private origin = 'http://localhost:3000';
  private workerInstanceId?: string;
  realtimePort!: number;
  controlPort!: number;

  get platformReference() {
    return `test-process-${this.child?.pid}`;
  }
  get isRunning() {
    return Boolean(this.child && this.child.exitCode === null && this.child.signalCode === null);
  }

  async start(
    databaseUrl: string,
    valkeyUrl: string,
    temporalAddress: string,
    options: {
      readonly publicOrigin?: string;
      readonly deploymentName?: string;
      readonly admit?: boolean;
      readonly leaseDurationMs?: number;
      readonly transferReservationMs?: number;
      readonly reattachmentMs?: number;
      readonly maximumParties?: number;
      readonly maximumConnections?: number;
      readonly databaseMaxConnections?: number;
      readonly persistQueueStats?: boolean;
    } = {},
  ) {
    this.routed = Boolean(options.publicOrigin);
    this.origin = options.publicOrigin ?? 'http://localhost:3000';
    this.realtimePort = await this.port();
    this.controlPort = await this.port();
    this.child = fork(join(__dirname, 'distributed-realtime-child.cjs'), {
      execArgv: [],
      env: { NODE_ENV: 'test', TMPDIR: new AppEnvironment().getOptionalString('TMPDIR') },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    this.child.stdout?.on('data', (data) => {
      this.diagnostics = (this.diagnostics + data).slice(-20000);
    });
    this.child.stderr?.on('data', (data) => {
      this.diagnostics = (this.diagnostics + data).slice(-20000);
    });
    await this.request(
      {
        type: 'start',
        databaseUrl,
        databaseMaxConnections: options.databaseMaxConnections ?? 6,
        persistQueueStats: options.persistQueueStats,
        instanceName: `distributed-test-${this.realtimePort}`,
        direct: !this.routed,
        environment: {
          FRONTEND_URL: options.publicOrigin ?? 'http://localhost:3000',
          FRONTEND_REQUIRE_HTTPS: 'false',
          BETTER_AUTH_SECRET: 'isolated-authentication-qualification-secret-with-no-deployment-value',
          REALTIME_PORT: String(this.realtimePort),
          REALTIME_CONTROL_PORT: String(this.controlPort),
          REALTIME_HANDOVER_REATTACHMENT_MS: String(options.reattachmentMs ?? (options.publicOrigin ? 1500 : 10000)),
          REALTIME_LEASE_DURATION_MS: String(options.leaseDurationMs ?? 8000),
          REALTIME_TRANSFER_RESERVATION_MS: String(options.transferReservationMs ?? 10000),
          REALTIME_MAXIMUM_PARTIES: String(options.maximumParties ?? 50),
          REALTIME_MAXIMUM_CONNECTIONS: String(options.maximumConnections ?? 3000),
          VALKEY_URL: valkeyUrl,
          TEMPORAL_ADDRESS: temporalAddress,
          TEMPORAL_NAMESPACE: 'phase04',
          TEMPORAL_DEPLOYMENT_NAME: options.deploymentName ?? `qualification-${this.realtimePort}`,
          APP_VERSION: 'qualification',
        },
      },
      'started',
    );
    const observation = await this.inspect();
    this.workerInstanceId = observation.workerInstanceId;
    if (options.admit === false) return observation;
    await this.control({
      action: 'bind',
      installationId: observation.installationId,
      workerInstanceId: observation.workerInstanceId,
      platformReference: this.platformReference,
    });
    await this.control({
      action: 'route',
      installationId: observation.installationId,
      workerInstanceId: observation.workerInstanceId,
      generation: 1,
      ready: true,
    });
    return this.inspect();
  }
  async inspect(): Promise<ProcessObservation> {
    const response = await fetch(`http://127.0.0.1:${this.controlPort}/inspect`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error(`PROCESS_INSPECTION_FAILED: ${this.diagnostics}`);
    return response.json();
  }
  async control(input: object): Promise<unknown> {
    const response = await fetch(`http://127.0.0.1:${this.controlPort}/lifecycle`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error(`PROCESS_CONTROL_FAILED: ${this.diagnostics}`);
    return response.json();
  }
  async advance(operation: CoordinationStart): Promise<PartyTransfer> {
    const reply = await this.request<{ transfer: PartyTransfer }>({ type: 'advance', operation }, 'advanced');
    return reply.transfer;
  }
  /** Stops at the committed native cutover so tests can inject loss before activation. */
  async cutover(operation: CoordinationStart): Promise<PartyTransfer> {
    const reply = await this.request<{ transfer: PartyTransfer }>({ type: 'cutover', operation }, 'cutover');
    return reply.transfer;
  }
  async startMeasurement(profilePath?: string, traceQueries = false): Promise<void> {
    await this.request({ type: 'measure-start', profilePath, traceQueries }, 'measurement-started');
  }
  async stopMeasurement(): Promise<Record<string, unknown>> {
    const reply = await this.request<{ measurements: Record<string, unknown> }>(
      { type: 'measure-stop' },
      'measurement-stopped',
    );
    return reply.measurements;
  }
  client(headers: Headers) {
    const endpoint = this.routed
      ? `${this.origin}/realtime/workers/${this.workerInstanceId}`
      : `http://127.0.0.1:${this.realtimePort}`;
    return new Client(endpoint, {
      headers: { cookie: headers.get('cookie') ?? '', origin: this.origin },
      urlBuilder: (url) => {
        if (!this.routed) url.pathname = url.pathname.replace(/^\/realtime\/workers\/[^/]+/, '');
        return url.href;
      },
    });
  }
  private request<T>(message: object, expectedType: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const child = this.child;
      if (!child) {
        reject(new Error('REALTIME_PROCESS_NOT_STARTED'));
        return;
      }
      const dispose = () => {
        clearTimeout(timeout);
        child.off('message', received);
        child.off('exit', exited);
        child.off('error', failed);
      };
      const failed = (error: Error) => {
        dispose();
        reject(error);
      };
      const exited = () => failed(new Error(`REALTIME_PROCESS_EXITED: ${this.diagnostics}`));
      const received = (reply: unknown) => {
        if (!reply || typeof reply !== 'object' || !('type' in reply)) return;
        if (reply.type === 'failed') failed(new Error(`${JSON.stringify(reply)}: ${this.diagnostics}`));
        else if (reply.type === expectedType) {
          dispose();
          resolve(reply as T);
        }
      };
      const timeout = setTimeout(() => failed(new Error(`REALTIME_PROCESS_TIMEOUT: ${this.diagnostics}`)), 20000);
      child.on('message', received);
      child.once('exit', exited);
      child.once('error', failed);
      child.send(message, (error) => {
        if (error) failed(error);
      });
    });
  }
  async close() {
    const child = this.child;
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, 'exit');
    const timeout = setTimeout(() => child.kill('SIGKILL'), 25000);
    try {
      if (child.connected) await this.request({ type: 'close' }, 'closed').catch(() => child.kill('SIGTERM'));
      else child.kill('SIGTERM');
      await exited;
    } finally {
      clearTimeout(timeout);
    }
  }
  async crash() {
    const child = this.child;
    if (!child || !this.isRunning) return;
    const exited = once(child, 'exit');
    child.kill('SIGKILL');
    await exited;
  }
  async preStop(configuration: FleetControlConnectionConfiguration) {
    return promisify(execFile)(process.execPath, [join(__dirname, '../../../../dist/commands/pre-stop.js')], {
      timeout: 35000,
      maxBuffer: 64 * 1024,
      encoding: 'utf8',
      env: {
        FLEET_CONTROL_URL: configuration.url,
        FLEET_CONTROL_TOKEN: configuration.token,
        REALTIME_CONTROL_PORT: String(this.controlPort),
        REALTIME_DRAIN_TIMEOUT_MS: '30000',
      },
    });
  }
  private async port() {
    const server = createServer();
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('TEST_TCP_ADDRESS_MISSING');
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    return address.port;
  }
}
