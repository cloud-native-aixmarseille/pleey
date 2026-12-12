import { vi } from 'vitest';
import { CoordinationOperationKind } from '../../application/lifecycle/ports/party-coordination.js';
import type { PartyTransferExecution } from '../../application/lifecycle/ports/party-transfer-execution.js';
import type { PartyTransferPersistence } from '../../application/lifecycle/ports/party-transfer-persistence.js';
import type { PartyTransfer } from '../../domain/lifecycle/entities/party-transfer.js';
import { PartyTransferKind, PartyTransferState } from '../../domain/lifecycle/enums/party-transfer-state.js';
import { WorkerLifecycleFixture } from './worker-lifecycle.fixture.js';

/** Controlled external effects for the application boundary, without database or native room startup. */
export class PartyTransferExecutionFixture {
  record: PartyTransfer;
  readonly operation;
  private readonly unexpected = async (): Promise<never> => {
    throw new Error('UNEXPECTED_TRANSFER_EFFECT');
  };
  private readonly transfer = async () => {
    this.record = { ...this.record, state: PartyTransferState.TRANSFERRED, destinationGeneration: 2 };
    return this.record;
  };
  readonly persistence: PartyTransferPersistence = {
    read: vi.fn(async () => this.record),
    finishEnded: vi.fn(async () => this.record),
    recover: vi.fn(this.transfer),
    content: this.unexpected,
    prepare: this.unexpected,
    reconcilePreparation: this.unexpected,
    mayDiscardPreparation: this.unexpected,
    cutover: this.unexpected,
    activate: this.unexpected,
    resume: this.unexpected,
    authorizeSourceDisposal: this.unexpected,
    observeSourceSettlement: this.unexpected,
    retainSource: this.unexpected,
  };
  readonly execution: PartyTransferExecution = {
    prepare: this.unexpected,
    cutover: vi.fn(async () => {
      await this.transfer();
    }),
    activate: vi.fn(async () => {
      this.record = { ...this.record, state: PartyTransferState.ACTIVE };
    }),
    disconnectSource: vi.fn(async () => {}),
    resume: this.unexpected,
    discardPreparation: this.unexpected,
  };

  constructor(kind = PartyTransferKind.HANDOVER) {
    this.record = new WorkerLifecycleFixture().transfer({
      kind,
      state: PartyTransferState.PREPARED,
      destinationGeneration: null,
    });
    this.operation = {
      version: 1 as const,
      kind: CoordinationOperationKind.TRANSFER,
      installationId: this.record.installationId,
      operationId: this.record.id,
    };
  }
}
