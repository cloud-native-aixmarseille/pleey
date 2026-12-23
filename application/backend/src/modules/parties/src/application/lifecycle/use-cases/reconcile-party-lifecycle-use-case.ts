import { Injectable } from '@nestjs/common';
import { CoordinationOperationKind } from '../ports/party-coordination.js';
import { PartyLifecycleReconciliation } from '../ports/party-lifecycle-reconciliation.js';
import { PartyRecoveryRequests } from '../ports/party-recovery-requests.js';
import { ReconcilePartyTransferUseCase } from './reconcile-party-transfer-use-case.js';

@Injectable()
export class ReconcilePartyLifecycleUseCase {
  constructor(
    private readonly records: PartyLifecycleReconciliation,
    private readonly recovery: PartyRecoveryRequests,
    private readonly transfers: ReconcilePartyTransferUseCase,
  ) {}
  async execute(installationId: string): Promise<void> {
    let cursor: string | null = null;
    for (;;) {
      const parties = await this.records.expiredParties(cursor, 100);
      if (!parties.length) break;
      for (const partyId of parties) await this.recovery.request(installationId, partyId);
      cursor = parties[parties.length - 1];
    }
    for (const operation of await this.records.unfinished(installationId)) {
      if (operation.kind === CoordinationOperationKind.TRANSFER) await this.transfers.execute(operation);
      await this.records.requestDelivery(operation);
    }
  }
}
