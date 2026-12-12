import { createEndpoint, createRouter, Server } from '@colyseus/core';
import { RedisDriver } from '@colyseus/redis-driver';
import { RedisPresence } from '@colyseus/redis-presence';
import { Encoder } from '@colyseus/schema';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import { PgBoss } from '@pleey/backend-jobs/runtime';
import {
  type PartyActivationCatalog,
  PartyActivationCatalogProvider,
  PartyRuntimeOperationKind,
} from '@pleey/backend-parties/application';
import { PARTY_RUNTIME_QUEUE } from '@pleey/backend-parties/infrastructure';
import {
  type RealtimeRuntimeConfiguration,
  RealtimeRuntimeConfigurationProvider,
} from '../configuration/realtime-runtime-configuration.js';
import { DistributedRealtime } from '../lifecycle/distributed-realtime.js';
import { RealtimeControlServer } from '../lifecycle/realtime-control-server.js';
import type { PartyRoom } from '../rooms/party-room.js';
import type { PartyRoomDependencies } from '../rooms/party-room-dependencies.js';
import { NativePartyRuntimeConsumer } from './native-party-runtime-consumer.js';

export const PartyRoomDependenciesProvider = Symbol('PartyRoomDependencies');
export const PartyRoomClassProvider = Symbol('PartyRoomClass');

@Injectable()
export class RealtimeServer implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(RealtimeServer.name);
  private server?: Server;
  private stopping = false;
  private ready = false;

  constructor(
    @Inject(RealtimeRuntimeConfigurationProvider) private readonly configuration: RealtimeRuntimeConfiguration,
    @Inject(PartyRoomDependenciesProvider) private readonly dependencies: PartyRoomDependencies,
    @Inject(PartyRoomClassProvider) private readonly roomClass: new () => PartyRoom,
    @Inject(PgBoss) private readonly jobs: PgBoss,
    @Inject(PartyActivationCatalogProvider) private readonly activations: PartyActivationCatalog,
    private readonly consumer: NativePartyRuntimeConsumer,
    @Optional() private readonly distributed?: DistributedRealtime,
    @Optional() private readonly control?: RealtimeControlServer,
  ) {}

  get isReady(): boolean {
    return this.ready && !this.stopping && (!this.distributed || this.distributed.isReady);
  }

  async onApplicationBootstrap(): Promise<void> {
    try {
      // Large-party full views otherwise repeatedly grow the native 16 KiB encoding buffer.
      // This remains Colyseus's serializer and buffer-growth strategy.
      Encoder.BUFFER_SIZE = 256 * 1024;
      this.server = new Server({
        transport: this.dependencies.transport,
        publicAddress: this.distributed?.publicAddress ?? this.configuration.publicAddress,
        ...(this.distributed
          ? {
              presence: new RedisPresence(this.distributed.configuration.valkeyUrl),
              driver: new RedisDriver(this.distributed.configuration.valkeyUrl),
              selectProcessIdToCreateRoom: this.distributed.selectProcess.bind(this.distributed),
            }
          : {}),
        gracefullyShutdown: false,
        greet: false,
        auth: false,
        logger: {
          debug: () => {},
          trace: () => {},
          info: () => {},
          warn: () => this.logger.warn('REALTIME_OPERATION_WARNING'),
          error: () => this.logger.error('REALTIME_OPERATION_FAILED'),
        },
      });
      if (this.distributed) {
        const workerInstanceId = this.distributed.workerInstanceId;
        this.server.router = createRouter({
          instance: createEndpoint(
            '/instance',
            { method: 'GET' },
            async () =>
              new Response(JSON.stringify({ workerInstanceId }), {
                headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
              }),
          ),
        });
      }
      this.server.define('party', this.roomClass).filterBy(['partyId']);
      await this.server.listen(this.configuration.port, this.configuration.hostname);
      await this.control?.start();
      if (!this.distributed) await this.consumer.start();
      let after: string | null = null;
      while (!this.distributed) {
        const ids = await this.activations.pending(after, 100);
        if (ids.length === 0) break;
        await this.jobs.insert(
          PARTY_RUNTIME_QUEUE,
          ids.map((partyId) => ({ data: { version: 1, kind: PartyRuntimeOperationKind.ACTIVATE, partyId } })),
        );
        after = ids[ids.length - 1];
      }
      this.ready = true;
    } catch (error) {
      await this.onModuleDestroy();
      throw error;
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    this.ready = false;
    try {
      try {
        await this.control?.stop();
      } finally {
        await this.consumer.stop();
      }
    } finally {
      const server = this.server;
      this.server = undefined;
      await server?.gracefullyShutdown(false);
    }
  }
}
