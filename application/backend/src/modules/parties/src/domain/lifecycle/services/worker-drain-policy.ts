import { PartyCommandNotAvailableError } from '../../errors/party-command-not-available.error.js';
import type { PartyTransfer } from '../entities/party-transfer.js';
import type {
  WorkerDrain,
  WorkerDrainDecision,
  WorkerDrainPartyFacts,
  WorkerDrainRequest,
} from '../entities/worker-drain.js';
import type { FleetCapacity, WorkerInstance, WorkerSettlement } from '../entities/worker-instance.js';
import { LifecycleRejection } from '../enums/lifecycle-rejection.js';
import { PartyTransferState } from '../enums/party-transfer-state.js';
import { WorkerAdmissionState } from '../enums/worker-admission-state.js';
import { WorkerDrainAction, WorkerDrainDeferral, WorkerDrainState } from '../enums/worker-drain-state.js';

export class WorkerDrainPolicy {
  private static readonly maximumConcurrentTransfers = 2;
  static readonly terminalStates: readonly WorkerDrainState[] = [WorkerDrainState.COMPLETED, WorkerDrainState.CANCELED];

  sourceDisappeared(worker: WorkerInstance): boolean {
    // Retirement without a route is recorded only after complete platform evidence proves disappearance.
    // A completed planned drain still has its route until native removal, and may be rearmed.
    return worker.admission === WorkerAdmissionState.RETIRED && !worker.routeReady;
  }
  transferAllowance(drain: WorkerDrain, decision: WorkerDrainDecision, transfers: readonly PartyTransfer[]): number {
    if (
      drain.cancellationRequested ||
      (decision.action !== WorkerDrainAction.START &&
        !(
          decision.action === WorkerDrainAction.KEEP &&
          (decision.deferral === WorkerDrainDeferral.SOURCE_NOT_SETTLED ||
            decision.deferral === WorkerDrainDeferral.TRANSFERS_PENDING)
        ))
    )
      return 0;
    const active = transfers.filter(
      (transfer) => ![PartyTransferState.COMPLETED, PartyTransferState.CANCELED].includes(transfer.state),
    ).length;
    return Math.max(0, WorkerDrainPolicy.maximumConcurrentTransfers - active);
  }

  selectTransfers(candidates: readonly WorkerDrainPartyFacts[], allowance: number): readonly WorkerDrainPartyFacts[] {
    return candidates.filter((candidate) => !candidate.ended).slice(0, allowance);
  }
  mayRetireCompletedParty(worker: WorkerInstance | null, ended: boolean): boolean {
    // Completed rooms need no successor. Retire them once removal is requested,
    // otherwise their own capacity demand prevents the final worker from draining.
    return (
      ended &&
      worker !== null &&
      (worker.drainId !== null ||
        [WorkerAdmissionState.DRAINING, WorkerAdmissionState.RETIRED].includes(worker.admission))
    );
  }

  advance(facts: {
    readonly drain: WorkerDrain;
    readonly worker: WorkerInstance;
    readonly transfers: readonly PartyTransfer[];
    readonly capacity: FleetCapacity;
    readonly settlement: WorkerSettlement | null;
    readonly anotherDrainActive: boolean;
    readonly competingTransfers: readonly PartyTransfer[];
    readonly unfinishedPartyOwners: readonly {
      readonly admission: WorkerAdmissionState | null;
      readonly expiresAtMs: number;
    }[];
    readonly nowMs: number;
    readonly maximumObservationAgeMs: number;
  }): WorkerDrainDecision {
    const { drain, transfers } = facts;
    if (WorkerDrainPolicy.terminalStates.includes(drain.state))
      return { action: WorkerDrainAction.KEEP, deferral: null };
    if (this.sourceDisappeared(facts.worker)) return { action: WorkerDrainAction.ABANDON, deferral: null };
    if (drain.cancellationRequested && this.canCancel(drain, transfers))
      return { action: WorkerDrainAction.CANCEL, deferral: null };
    // A vanished room is absent from live capacity. Retain the fleet until its durable party
    // is placed again, otherwise a concurrent reduction can consume the capacity recovery needs.
    const recoveryPending = facts.unfinishedPartyOwners.some(
      (owner) =>
        owner.admission === null ||
        owner.admission === WorkerAdmissionState.RETIRED ||
        owner.expiresAtMs <= facts.nowMs,
    );
    const capacity = recoveryPending
      ? WorkerDrainDeferral.RECOVERY_PENDING
      : this.capacity(drain.workerInstanceId, facts.capacity, facts.nowMs, facts.maximumObservationAgeMs);
    if (drain.state !== WorkerDrainState.DRAINING) {
      const deferral = facts.anotherDrainActive
        ? WorkerDrainDeferral.ANOTHER_DRAIN_ACTIVE
        : facts.competingTransfers.some((transfer) =>
              [
                PartyTransferState.REQUESTED,
                PartyTransferState.PREPARED,
                PartyTransferState.TRANSFERRED,
                PartyTransferState.ACTIVE,
              ].includes(transfer.state),
            )
          ? WorkerDrainDeferral.TRANSFERS_PENDING
          : capacity;
      return deferral
        ? { action: WorkerDrainAction.DEFER, deferral }
        : { action: WorkerDrainAction.START, deferral: null };
    }
    const deferral =
      capacity ??
      (facts.settlement ? this.completion(drain, transfers, facts.settlement) : WorkerDrainDeferral.SOURCE_NOT_SETTLED);
    return deferral
      ? { action: WorkerDrainAction.KEEP, deferral }
      : { action: WorkerDrainAction.COMPLETE, deferral: null };
  }

  assertIdentity(worker: WorkerInstance | null, request: WorkerDrainRequest): asserts worker is WorkerInstance {
    if (
      !worker ||
      worker.id !== request.workerInstanceId ||
      worker.installationId !== request.installationId ||
      worker.platformReference !== request.platformReference
    )
      throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.STALE_WORKER });
  }

  assertTarget(worker: WorkerInstance | null, request: WorkerDrainRequest): asserts worker is WorkerInstance {
    this.assertIdentity(worker, request);
    if (worker.generation !== request.expectedGeneration)
      throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.STALE_WORKER });
  }

  begin(worker: WorkerInstance, request: WorkerDrainRequest, existing: WorkerDrain | null): WorkerDrain {
    if (existing) {
      if (
        existing.id !== request.operationId ||
        existing.workerInstanceId !== worker.id ||
        existing.installationId !== request.installationId ||
        existing.generation !== request.expectedGeneration
      )
        throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.DRAIN_CONFLICT });
      return existing;
    }
    this.assertTarget(worker, request);
    if (worker.admission === WorkerAdmissionState.RETIRED || worker.drainId)
      throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.DRAIN_CONFLICT });
    return {
      id: request.operationId,
      installationId: request.installationId,
      workerInstanceId: worker.id,
      generation: worker.generation,
      state: WorkerDrainState.REQUESTED,
      cancellationRequested: false,
      deferral: null,
    };
  }

  capacity(sourceId: string, fleet: FleetCapacity, nowMs: number, maximumAgeMs: number): WorkerDrainDeferral | null {
    if (!fleet.complete || fleet.observedAtMs > nowMs || nowMs - fleet.observedAtMs > maximumAgeMs)
      return WorkerDrainDeferral.INVENTORY_UNAVAILABLE;
    if (
      fleet.workers.some(
        (worker) =>
          worker.rooms.length !== worker.parties ||
          worker.rooms.reduce((sum, room) => sum + room.connections, 0) !== worker.connections,
      )
    )
      return WorkerDrainDeferral.INVENTORY_UNAVAILABLE;
    const source = fleet.workers.find((worker) => worker.workerInstanceId === sourceId);
    if (!source) return WorkerDrainDeferral.INVENTORY_UNAVAILABLE;
    const remaining = fleet.workers.filter((worker) => worker.workerInstanceId !== sourceId);
    if (
      remaining.some(
        (worker) => worker.parties > worker.maximumParties || worker.connections > worker.maximumConnections,
      )
    )
      return WorkerDrainDeferral.CAPACITY_UNAVAILABLE;
    const destinations = remaining
      .filter((worker) => worker.available)
      .map((worker) => ({
        parties: worker.maximumParties - worker.parties,
        connections: worker.maximumConnections - worker.connections,
      }));
    // Conservative whole-party packing proves a feasible distribution without choosing Colyseus room owners.
    // A heuristic rejection defers removal; it never authorizes oversubscribed capacity.
    for (const connections of source.rooms.map((room) => room.connections).sort((left, right) => right - left)) {
      const destination = destinations
        .filter((worker) => worker.parties > 0 && worker.connections >= connections)
        .sort((left, right) => left.connections - right.connections)[0];
      if (!destination) return WorkerDrainDeferral.CAPACITY_UNAVAILABLE;
      destination.parties--;
      destination.connections -= connections;
    }
    return null;
  }

  canCancel(drain: WorkerDrain, transfers: readonly PartyTransfer[]): boolean {
    return (
      drain.state !== WorkerDrainState.CANCELED &&
      !transfers.some((transfer) =>
        [PartyTransferState.TRANSFERRED, PartyTransferState.FINISHING].includes(transfer.state),
      ) &&
      !transfers.some((transfer) => transfer.state === PartyTransferState.ACTIVE && !transfer.sourceSettled)
    );
  }

  canceledTransferIds(transfers: readonly PartyTransfer[]): readonly string[] {
    return transfers
      .filter((transfer) => [PartyTransferState.REQUESTED, PartyTransferState.PREPARED].includes(transfer.state))
      .map((transfer) => transfer.id);
  }

  completion(
    drain: WorkerDrain,
    transfers: readonly PartyTransfer[],
    source: WorkerSettlement,
  ): WorkerDrainDeferral | null {
    if (
      source.workerInstanceId !== drain.workerInstanceId ||
      source.operationId !== drain.id ||
      source.generation !== drain.generation
    )
      throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.STALE_WORKER });
    if (
      transfers.some(
        (transfer) =>
          ![PartyTransferState.ACTIVE, PartyTransferState.COMPLETED].includes(transfer.state) ||
          !transfer.sourceSettled,
      )
    )
      return WorkerDrainDeferral.TRANSFERS_PENDING;
    if (
      source.residentRooms ||
      source.pendingSeats ||
      source.pendingMutations ||
      source.ownedParties ||
      source.pendingPublications
    )
      return WorkerDrainDeferral.SOURCE_NOT_SETTLED;
    return null;
  }
}
