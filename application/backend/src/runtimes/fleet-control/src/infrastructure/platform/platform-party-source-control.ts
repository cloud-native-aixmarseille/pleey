import { PartySourceControl, WorkerInstancePersistence } from '@pleey/backend-parties/application';
import { type PartySourceSettlement, type PartyTransfer, WorkerControlAction } from '@pleey/backend-parties/lifecycle';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { NativeWorkerAccess } from './native-worker-access.js';
import { sourceSettlementSchema } from './worker-control-codec.js';

export class PlatformPartySourceControl extends PartySourceControl {
  constructor(
    private readonly access: NativeWorkerAccess,
    private readonly workers: WorkerInstancePersistence,
  ) {
    super();
  }
  async settle(transfer: PartyTransfer): Promise<PartySourceSettlement> {
    if (!transfer.sourceWorkerInstanceId) throw new OperationalError('PARTY_SOURCE_UNAVAILABLE');
    const worker = await this.workers.read(transfer.installationId, transfer.sourceWorkerInstanceId);
    if (!worker) throw new OperationalError('PARTY_SOURCE_UNAVAILABLE');
    const request = {
      installationId: transfer.installationId,
      operationId: transfer.id,
      partyId: transfer.partyId,
      workerInstanceId: worker.id,
      sourceGeneration: transfer.sourceGeneration,
    };
    const target = await this.access.target(worker);
    if (!target) return { ...request, settled: true };
    return sourceSettlementSchema.parse(
      await this.access.platform.invoke(
        target,
        this.access.codec.command({ action: WorkerControlAction.SETTLE_PARTY, ...request }),
      ),
    );
  }
}
