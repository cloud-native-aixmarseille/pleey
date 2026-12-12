import { createServer, type Server } from 'node:http';
import { matchMaker } from '@colyseus/core';
import { Logger } from '@nestjs/common';
import { WorkerControlAction } from '@pleey/backend-parties/lifecycle';
import { z } from 'zod';
import { NativePartyRuntimeConsumer } from '../infrastructure/native-party-runtime-consumer.js';
import { PartyRoom } from '../rooms/party-room.js';
import { DistributedRealtime } from './distributed-realtime.js';
import { RealtimePreparationWorker } from './realtime-preparation-worker.js';

const target = z.object({ installationId: z.uuid(), workerInstanceId: z.uuid() });
const command = z.discriminatedUnion('action', [
  target
    .extend({
      action: z.literal(WorkerControlAction.SETTLE_PARTY),
      operationId: z.uuid(),
      partyId: z.uuid(),
      sourceGeneration: z.number().int().min(0),
    })
    .strict(),
  target
    .extend({ action: z.literal(WorkerControlAction.BIND), platformReference: z.string().min(1).max(256) })
    .strict(),
  target
    .extend({
      action: z.literal(WorkerControlAction.ROUTE),
      generation: z.number().int().positive(),
      ready: z.boolean(),
    })
    .strict(),
  target.extend({ action: z.literal(WorkerControlAction.RECONCILE) }).strict(),
  target
    .extend({
      action: z.literal(WorkerControlAction.SETTLEMENT),
      operationId: z.uuid(),
      generation: z.number().int().positive(),
    })
    .strict(),
]);

/** Reachable only through exact-container exec. No public socket or platform credentials. */
export class RealtimeControlServer {
  private readonly logger = new Logger(RealtimeControlServer.name);
  private server?: Server;
  constructor(
    private readonly distributed: DistributedRealtime,
    private readonly preparation: RealtimePreparationWorker,
    private readonly consumer: NativePartyRuntimeConsumer,
  ) {}

  async start() {
    const server = createServer(
      { requestTimeout: 5000, headersTimeout: 5000, maxHeaderSize: 4096 },
      (request, response) => {
        void (async () => {
          if (request.headers.host !== `127.0.0.1:${this.distributed.configuration.controlPort}`)
            throw new Error('INVALID_CONTROL_HOST');
          response.setHeader('content-type', 'application/json');
          response.setHeader('cache-control', 'no-store');
          if (request.method === 'GET' && request.url === '/inspect') {
            const worker = await this.distributed.refresh();
            response.end(
              JSON.stringify({
                installationId: this.distributed.installationId,
                workerInstanceId: this.distributed.workerInstanceId,
                processId: matchMaker.processId,
                publicAddress: this.distributed.publicAddress,
                releaseId: this.distributed.configuration.coordination.buildId,
                worker,
                statistics: await this.distributed.inspectCapacity(),
              }),
            );
            return;
          }
          if (request.method !== 'POST' || request.url !== '/lifecycle') {
            response.writeHead(404).end();
            return;
          }
          let length = 0;
          const chunks: Buffer[] = [];
          for await (const chunk of request) {
            length += chunk.length;
            if (length > 4096) throw new Error('CONTROL_INPUT_TOO_LARGE');
            chunks.push(chunk);
          }
          const input = command.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
          if (
            input.installationId !== this.distributed.installationId ||
            input.workerInstanceId !== this.distributed.workerInstanceId
          )
            throw new Error('STALE_CONTROL_TARGET');
          let result: unknown;
          if (input.action === WorkerControlAction.BIND) result = await this.distributed.bind(input.platformReference);
          else if (input.action === WorkerControlAction.ROUTE) {
            result = await this.distributed.workers.route(
              input.installationId,
              input.workerInstanceId,
              input.generation,
              input.ready,
            );
            try {
              result = await this.reconcile();
            } catch (error) {
              await this.distributed.workers.route(
                input.installationId,
                input.workerInstanceId,
                input.generation,
                false,
              );
              await this.distributed.refresh();
              throw error;
            }
          } else if (input.action === WorkerControlAction.RECONCILE) {
            result = await this.reconcile();
          } else if (input.action === WorkerControlAction.SETTLE_PARTY) {
            await this.distributed.transfers.authorizeSourceDisposal(input);
            const rooms = await matchMaker.query({
              name: 'party',
              partyId: input.partyId,
              processId: matchMaker.processId,
            });
            for (const listing of rooms) {
              const room = matchMaker.getLocalRoomById(listing.roomId);
              if (room instanceof PartyRoom)
                await room.disposeTransferredParty(input.operationId, input.sourceGeneration);
            }
            result = { ...input, settled: !this.distributed.hasPartyResources(input.partyId) };
          } else {
            const worker = await this.distributed.refresh();
            if (!this.distributed.acceptsPlacement) {
              await this.consumer.stop();
              await this.preparation.synchronize();
            }
            const ownedParties = await this.distributed.workers.ownedParties(input.workerInstanceId);
            // Resource lifetime spans native construction through actual lane/publication disposal.
            result =
              this.distributed.hasRoomResources || matchMaker.stats.local.roomCount > 0
                ? null
                : {
                    workerInstanceId: this.distributed.workerInstanceId,
                    operationId: worker?.drainId,
                    generation: worker?.generation,
                    residentRooms: 0,
                    pendingSeats: 0,
                    pendingMutations: 0,
                    pendingPublications: 0,
                    ownedParties,
                  };
          }
          response.end(JSON.stringify(result));
        })().catch(() => {
          this.logger.warn('REALTIME_CONTROL_FAILED');
          if (!response.headersSent) response.writeHead(503, { 'content-type': 'application/json' });
          response.end('{"error":"REALTIME_CONTROL_FAILED"}');
        });
      },
    );
    this.server = server;
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(this.distributed.configuration.controlPort, '127.0.0.1', resolve);
    });
  }
  private async reconcile() {
    for (const listing of await matchMaker.query({ name: 'party', processId: matchMaker.processId })) {
      const room = matchMaker.getLocalRoomById(listing.roomId);
      if (room instanceof PartyRoom) {
        await room.reconcilePreparation();
        await room.retireCompletedExecution();
      }
    }
    await this.preparation.synchronize();
    if (this.distributed.acceptsPlacement) await this.consumer.start();
    else await this.consumer.stop();
    return this.distributed.refresh();
  }
  async stop() {
    const server = this.server;
    this.server = undefined;
    if (server)
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeIdleConnections();
      });
    await this.preparation.stop();
  }
}
