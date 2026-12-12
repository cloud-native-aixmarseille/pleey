import { matchMaker } from '@colyseus/core';
import { Inject, Injectable } from '@nestjs/common';
import { ActiveJobHandlers, PgBoss } from '@pleey/backend-jobs/runtime';
import { type PartyRuntimeOperation, PartyRuntimeOperationKind } from '@pleey/backend-parties/application';
import { PARTY_RUNTIME_QUEUE } from '@pleey/backend-parties/infrastructure';
import { OperationalError } from '@pleey/backend-primitives/errors';
import type { PartyRoom } from '../rooms/party-room.js';
import { NativePartyActivation } from './native-party-activation.js';
import { partyRuntimeOperationSchema } from './party-runtime-operation-schema.js';

@Injectable()
export class NativePartyRuntimeConsumer {
  private consumerId?: string;
  private accepting = false;
  private transition: Promise<void> = Promise.resolve();
  private readonly handlers = new ActiveJobHandlers();
  constructor(
    @Inject(PgBoss) private readonly jobs: PgBoss,
    private readonly activation: NativePartyActivation,
  ) {}

  start(): Promise<void> {
    return this.synchronize(true);
  }
  stop(): Promise<void> {
    return this.synchronize(false);
  }

  private synchronize(accepting: boolean): Promise<void> {
    this.transition = this.transition
      .catch(() => {})
      .then(async () => {
        this.accepting = accepting;
        if (!accepting) {
          const consumerId = this.consumerId;
          this.consumerId = undefined;
          try {
            if (consumerId) await this.jobs.offWork(PARTY_RUNTIME_QUEUE, { id: consumerId, wait: true });
          } finally {
            // A native job timeout is not proof that its underlying SQL or RPC has settled.
            await this.handlers.settle();
          }
        } else if (!this.consumerId) {
          this.consumerId = await this.jobs.work<PartyRuntimeOperation>(
            PARTY_RUNTIME_QUEUE,
            { batchSize: 1, localConcurrency: 2, pollingIntervalSeconds: 0.5 },
            async ([job]) => {
              if (!this.accepting || !job) throw new OperationalError('REALTIME_STOPPING');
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
        }
      });
    return this.transition;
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
    const { roomId } = await this.activation.activate(partyId);
    if (input.kind === PartyRuntimeOperationKind.RETIRE)
      await matchMaker.remoteRoomCall<PartyRoom>(roomId, 'expireIdentity', [input.operation], 10000);
    if (input.kind === PartyRuntimeOperationKind.TRANSFER)
      await matchMaker.remoteRoomCall<PartyRoom>(roomId, 'transferIdentity', [input.operation], 10000);
  }
}
