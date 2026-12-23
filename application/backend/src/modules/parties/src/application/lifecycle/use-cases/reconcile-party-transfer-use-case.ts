import { Injectable } from '@nestjs/common';
import { PartyCommandNotAvailableError } from '../../../domain/errors/party-command-not-available.error.js';
import { LifecycleRejection } from '../../../domain/lifecycle/enums/lifecycle-rejection.js';
import { PartyTransferState } from '../../../domain/lifecycle/enums/party-transfer-state.js';
import { PartyTransferPolicy } from '../../../domain/lifecycle/services/party-transfer-policy.js';
import type { CoordinationStart } from '../ports/party-coordination.js';
import { PartySourceControl } from '../ports/party-source-control.js';
import { PartyTransferPersistence } from '../ports/party-transfer-persistence.js';

@Injectable()
export class ReconcilePartyTransferUseCase {
  constructor(
    private readonly transfers: PartyTransferPersistence,
    private readonly source: PartySourceControl,
    private readonly policy: PartyTransferPolicy,
  ) {}
  async execute(operation: CoordinationStart): Promise<void> {
    const transfer = await this.transfers.read(operation.operationId);
    if (!transfer || transfer.installationId !== operation.installationId)
      throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.TRANSFER_CHANGED });
    if ([PartyTransferState.REQUESTED, PartyTransferState.PREPARED].includes(transfer.state))
      await this.transfers.reconcilePreparation(transfer.id);
    if (this.policy.needsSourceSettlement(transfer))
      await this.transfers.observeSourceSettlement(await this.source.settle(transfer));
  }
}
