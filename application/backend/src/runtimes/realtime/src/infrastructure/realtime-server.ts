import { matchMaker, Server } from '@colyseus/core';
import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { ActiveJobHandlers, PgBoss } from '@pleey/backend-jobs/runtime';
import {
  type PartyActivationCatalog,
  PartyActivationCatalogProvider,
  type PartyRuntimeOperation,
  PartyRuntimeOperationKind,
} from '@pleey/backend-parties/application';

import { PARTY_RUNTIME_QUEUE } from '@pleey/backend-parties/infrastructure';
import { OperationalError } from '@pleey/backend-primitives/errors';
import {
  type RealtimeRuntimeConfiguration,
  RealtimeRuntimeConfigurationProvider,
} from '../configuration/realtime-runtime-configuration.js';
import type { PartyRoom } from '../rooms/party-room.js';
import type { PartyRoomDependencies } from '../rooms/party-room-dependencies.js';
import { partyRuntimeOperationSchema } from './party-runtime-operation-schema.js';

export const PartyRoomDependenciesProvider = Symbol('PartyRoomDependencies');
export const PartyRoomClassProvider = Symbol('PartyRoomClass');

@Injectable()
export class RealtimeServer implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(RealtimeServer.name);
  private server?: Server;
  private consumerId?: string;
  private stopping = false;
  private ready = false;
  private readonly handlers = new ActiveJobHandlers();

  constructor(
    @Inject(RealtimeRuntimeConfigurationProvider) private readonly configuration: RealtimeRuntimeConfiguration,
    @Inject(PartyRoomDependenciesProvider) private readonly dependencies: PartyRoomDependencies,
    @Inject(PartyRoomClassProvider) private readonly roomClass: new () => PartyRoom,
    @Inject(PgBoss) private readonly jobs: PgBoss,
    @Inject(PartyActivationCatalogProvider) private readonly activations: PartyActivationCatalog,
  ) {}

  get isReady(): boolean {
    return this.ready && !this.stopping;
  }

  async onApplicationBootstrap(): Promise<void> {
    try {
      this.server = new Server({
        transport: this.dependencies.transport,
        publicAddress: this.configuration.publicAddress,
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
      this.server.define('party', this.roomClass).filterBy(['partyId']);
      await this.server.listen(this.configuration.port, this.configuration.hostname);
      this.consumerId = await this.jobs.work<PartyRuntimeOperation>(
        PARTY_RUNTIME_QUEUE,
        { batchSize: 1, localConcurrency: 2, pollingIntervalSeconds: 0.5 },
        async ([job]) => {
          if (this.stopping || !job) throw new OperationalError('REALTIME_STOPPING');
          const parsed = partyRuntimeOperationSchema.safeParse(job.data);
          if (!parsed.success) throw new OperationalError('UNSUPPORTED_PARTY_RUNTIME_OPERATION');
          job.signal.throwIfAborted();
          try {
            await this.handlers.run(() => this.execute(parsed.data));
          } catch {
            throw new OperationalError('PARTY_RUNTIME_OPERATION_FAILED');
          }
        },
      );
      let after: string | null = null;
      for (;;) {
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
      if (this.consumerId) await this.jobs.offWork(PARTY_RUNTIME_QUEUE, { id: this.consumerId, wait: true });
      // pg-boss can time out a handler before its underlying work settles.
      // Keep owned operations alive until actual SQL/lane settlement.
    } finally {
      await this.handlers.settle();
      const server = this.server;
      this.server = undefined;
      await server?.gracefullyShutdown(false);
    }
  }

  private async execute(input: PartyRuntimeOperation): Promise<void> {
    const partyId =
      input.kind === PartyRuntimeOperationKind.ACTIVATE
        ? input.partyId
        : input.kind === PartyRuntimeOperationKind.RETIRE
          ? input.operation.partyId
          : input.operation.kind === 'LEAVE_OTHER_PARTY'
            ? input.operation.target?.partyId
            : input.operation.source.partyId;
    if (!partyId) throw new OperationalError('PARTY_OPERATION_MISMATCH');
    const { roomId } = await this.dependencies.activation.activate(partyId);
    if (input.kind === PartyRuntimeOperationKind.RETIRE)
      await matchMaker.remoteRoomCall<PartyRoom>(roomId, 'expireIdentity', [input.operation], 10_000);
    if (input.kind === PartyRuntimeOperationKind.TRANSFER)
      await matchMaker.remoteRoomCall<PartyRoom>(roomId, 'transferIdentity', [input.operation], 10_000);
  }
}
