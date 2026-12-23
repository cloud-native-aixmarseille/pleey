import { setTimeout as delay } from 'node:timers/promises';
import type { ExpiringParticipation, IdentityTransferAction } from '@pleey/backend-identity/api';
import type { PgBoss } from '@pleey/backend-jobs/runtime';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { v5 as uuidv5 } from 'uuid';
import {
  type PartyRuntimeOperation,
  PartyRuntimeOperationKind,
} from '../../application/shared/ports/party-runtime-operations.js';

import { PARTY_RUNTIME_QUEUE } from './party-runtime-queue.js';

/** Native durable delivery to the realtime consumer, independent of process colocation. */
export class PgBossPartyIdentityDelivery {
  constructor(private readonly jobs: PgBoss) {}

  expire(operation: ExpiringParticipation, signal?: AbortSignal): Promise<void> {
    return this.deliver(
      { version: 1, kind: PartyRuntimeOperationKind.RETIRE, operation },
      [
        PartyRuntimeOperationKind.RETIRE,
        operation.operationId,
        operation.generation,
        operation.partyId,
        operation.participantId,
      ],
      signal,
    );
  }

  transfer(operation: IdentityTransferAction, signal?: AbortSignal): Promise<void> {
    return this.deliver(
      { version: 1, kind: PartyRuntimeOperationKind.TRANSFER, operation },
      [
        PartyRuntimeOperationKind.TRANSFER,
        operation.transferId,
        operation.generation,
        operation.kind,
        operation.source.id,
        operation.target?.id ?? null,
      ],
      signal,
    );
  }

  private async deliver(
    operation: PartyRuntimeOperation,
    identity: readonly (string | number | null)[],
    signal?: AbortSignal,
  ): Promise<void> {
    const waiting = AbortSignal.any([AbortSignal.timeout(10_000), ...(signal ? [signal] : [])]);
    waiting.throwIfAborted();
    const id = uuidv5(JSON.stringify(['pleey', ...identity]), uuidv5.URL);
    await this.jobs.send(PARTY_RUNTIME_QUEUE, operation, { id });
    const [existing] = await this.jobs.findJobs(PARTY_RUNTIME_QUEUE, { id, limit: 1 });
    if (existing?.state === 'failed' || existing?.state === 'cancelled') await this.jobs.retry(PARTY_RUNTIME_QUEUE, id);
    for (;;) {
      waiting.throwIfAborted();
      const [job] = await this.jobs.findJobs(PARTY_RUNTIME_QUEUE, { id, limit: 1 });
      if (!job) throw new OperationalError('PARTY_OPERATION_NOT_FOUND');
      if (job.state === 'completed') return;
      if (job.state === 'failed' || job.state === 'cancelled')
        throw new OperationalError('PARTY_OPERATION_UNAVAILABLE');
      // Stopping the wait never cancels a durable effect or releases its authoritative lane.
      await delay(100, undefined, { signal: waiting });
    }
  }
}
