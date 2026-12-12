import { Injectable } from '@nestjs/common';
import { PartyCommandNotAvailableError } from '../../../domain/errors/party-command-not-available.error.js';
import type { PartyTransfer } from '../../../domain/lifecycle/entities/party-transfer.js';
import { LifecycleRejection } from '../../../domain/lifecycle/enums/lifecycle-rejection.js';
import { PartyTransferKind, PartyTransferState } from '../../../domain/lifecycle/enums/party-transfer-state.js';
import type { CoordinationStart } from '../ports/party-coordination.js';
import { PartyTransferExecution } from '../ports/party-transfer-execution.js';
import { PartyTransferPersistence } from '../ports/party-transfer-persistence.js';

@Injectable()
export class AdvancePartyTransferUseCase {
  constructor(
    private readonly persistence: PartyTransferPersistence,
    private readonly execution: PartyTransferExecution,
  ) {}
  async execute(operation: CoordinationStart) {
    const known = await this.read(operation);
    const transfer = [PartyTransferState.REQUESTED, PartyTransferState.PREPARED].includes(known.state)
      ? await this.persistence.finishEnded(operation.operationId)
      : known;
    switch (transfer.state) {
      case PartyTransferState.REQUESTED:
        await this.execution.prepare(transfer);
        break;
      case PartyTransferState.PREPARED: {
        if (transfer.kind === PartyTransferKind.RECOVERY) await this.persistence.recover(transfer.id);
        else await this.execution.cutover(transfer);
        // The committed fence already prevents source effects. Activate the prepared successor
        // in this activity, without placing source disposal or another engine poll in the pause.
        // A failed activation is retried from the durable TRANSFERRED state below.
        const committed = await this.read(operation);
        if (committed.state === PartyTransferState.TRANSFERRED) await this.activate(operation, committed);
        break;
      }
      case PartyTransferState.TRANSFERRED:
        await this.activate(operation, transfer);
        break;
      case PartyTransferState.ACTIVE:
        await this.execution.resume(transfer);
        break;
      case PartyTransferState.FINISHING:
      case PartyTransferState.CANCELED:
        await this.execution.discardPreparation(transfer);
        break;
      case PartyTransferState.COMPLETED:
        break;
    }
    return this.read(operation);
  }

  private async activate(operation: CoordinationStart, transfer: PartyTransfer) {
    await this.execution.activate(transfer);
    const active = await this.read(operation);
    if (
      active.kind === PartyTransferKind.HANDOVER &&
      active.state === PartyTransferState.ACTIVE &&
      active.sourceRoomId &&
      !active.sourceSettled
    ) {
      try {
        await this.execution.disconnectSource(active);
      } catch {
        // The committed successor is usable. Fleet reconciliation must still
        // settle the exact source even if this optional notification fails.
      }
    }
  }

  private async read(operation: CoordinationStart) {
    const current = await this.persistence.read(operation.operationId);
    if (!current || current.installationId !== operation.installationId)
      throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.TRANSFER_CHANGED });
    return current;
  }
}
