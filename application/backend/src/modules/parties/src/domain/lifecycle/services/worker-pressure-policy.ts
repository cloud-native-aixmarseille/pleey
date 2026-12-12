import type { PartyTransfer } from '../entities/party-transfer.js';
import type { FleetCapacity, WorkerCapacity, WorkerInstance } from '../entities/worker-instance.js';
import { PartyTransferKind } from '../enums/party-transfer-state.js';
import { WorkerAdmissionState } from '../enums/worker-admission-state.js';

export interface WorkerPressureObservation {
  readonly generation: number;
  readonly sinceMs: number;
  readonly observedAtMs: number;
}

/** Optional relief is conservative; required drain/recovery retains its own capacity contract. */
export class WorkerPressurePolicy {
  static readonly stabilizationMs = 30_000;
  static readonly cooldownMs = 60_000;
  static readonly maximumObservationAgeMs = 10_000;
  private static readonly pressureRatio = 0.9;
  private static readonly destinationRatio = 0.75;

  selective(transfer: PartyTransfer | null): boolean {
    return transfer?.kind === PartyTransferKind.HANDOVER && transfer.drainId === null;
  }

  ownsCandidate(
    workerInstanceId: string,
    owner:
      | { readonly workerInstanceId: string | null; readonly leaseToken: string | null; readonly expiresAt: Date }
      | undefined,
    party: { readonly endedAt: Date | null; readonly deletedAt: Date | null } | undefined,
    nowMs: number,
    observedAtMs: number,
  ): boolean {
    return Boolean(
      owner &&
        party &&
        owner.workerInstanceId === workerInstanceId &&
        owner.leaseToken &&
        owner.expiresAt.getTime() > nowMs &&
        !party.endedAt &&
        !party.deletedAt &&
        observedAtMs <= nowMs &&
        nowMs - observedAtMs <= WorkerPressurePolicy.maximumObservationAgeMs,
    );
  }

  acceptsDestination(
    capacity: Pick<WorkerCapacity, 'parties' | 'connections' | 'maximumParties' | 'maximumConnections'>,
    connections: number,
  ): boolean {
    return (
      Number.isSafeInteger(connections) &&
      connections >= 0 &&
      (capacity.parties + 1) / capacity.maximumParties <= WorkerPressurePolicy.destinationRatio &&
      (capacity.connections + connections) / capacity.maximumConnections <= WorkerPressurePolicy.destinationRatio
    );
  }

  observe(fleet: FleetCapacity | null, previous: ReadonlyMap<string, WorkerPressureObservation>) {
    const observations = new Map<string, WorkerPressureObservation>();
    if (!fleet || !this.complete(fleet)) return { observations, sources: [] };
    const sources: string[] = [];
    for (const worker of fleet.workers) {
      if (!worker.available || this.occupancy(worker) < WorkerPressurePolicy.pressureRatio) continue;
      const last = previous.get(worker.workerInstanceId);
      const continuous =
        last &&
        last.generation === worker.generation &&
        fleet.observedAtMs >= last.observedAtMs &&
        fleet.observedAtMs - last.observedAtMs <= WorkerPressurePolicy.maximumObservationAgeMs;
      const observation = {
        generation: worker.generation,
        sinceMs: continuous ? last.sinceMs : fleet.observedAtMs,
        observedAtMs: fleet.observedAtMs,
      };
      observations.set(worker.workerInstanceId, observation);
      if (fleet.observedAtMs - observation.sinceMs >= WorkerPressurePolicy.stabilizationMs)
        sources.push(worker.workerInstanceId);
    }
    return { observations, sources };
  }

  select(input: {
    readonly fleet: FleetCapacity;
    readonly sources: readonly string[];
    readonly workers: readonly WorkerInstance[];
    readonly transferPending: boolean;
    readonly ownership: readonly { readonly workerInstanceId: string | null; readonly expiresAtMs: number }[];
    readonly lastTransferAtMs: number | null;
    readonly nowMs: number;
  }) {
    const { fleet, nowMs } = input;
    if (
      !this.complete(fleet) ||
      fleet.observedAtMs > nowMs ||
      nowMs - fleet.observedAtMs > WorkerPressurePolicy.maximumObservationAgeMs ||
      input.transferPending ||
      input.ownership.some(
        (owner) => owner.expiresAtMs <= nowMs || !input.workers.some((worker) => worker.id === owner.workerInstanceId),
      ) ||
      (input.lastTransferAtMs !== null && nowMs - input.lastTransferAtMs < WorkerPressurePolicy.cooldownMs) ||
      input.workers.some(
        (worker) => worker.drainId !== null || worker.admission !== WorkerAdmissionState.SERVING || !worker.routeReady,
      ) ||
      input.workers.length !== fleet.workers.length ||
      fleet.workers.some(
        (capacity) =>
          !capacity.available ||
          !input.workers.some(
            (worker) => worker.id === capacity.workerInstanceId && worker.generation === capacity.generation,
          ),
      )
    )
      return null;
    const sources = fleet.workers
      .filter(
        (worker) =>
          input.sources.includes(worker.workerInstanceId) &&
          this.occupancy(worker) >= WorkerPressurePolicy.pressureRatio,
      )
      .sort((left, right) => this.occupancy(right) - this.occupancy(left));
    for (const source of sources) {
      for (const room of [...source.rooms].sort((left, right) => right.connections - left.connections)) {
        if (
          room.partyId &&
          fleet.workers.some(
            (destination) =>
              destination.workerInstanceId !== source.workerInstanceId &&
              this.acceptsDestination(destination, room.connections),
          )
        )
          return { source, room: { ...room, partyId: room.partyId } };
      }
    }
    return null;
  }

  private occupancy(worker: WorkerCapacity): number {
    return Math.max(worker.parties / worker.maximumParties, worker.connections / worker.maximumConnections);
  }

  private complete(fleet: FleetCapacity): boolean {
    return (
      fleet.complete &&
      fleet.workers.every(
        (worker) =>
          worker.maximumParties > 0 &&
          worker.maximumConnections > 0 &&
          worker.rooms.length === worker.parties &&
          worker.rooms.every((room) => room.partyId !== null) &&
          new Set(worker.rooms.map((room) => room.partyId)).size === worker.rooms.length &&
          worker.rooms.reduce((sum, room) => sum + room.connections, 0) === worker.connections,
      )
    );
  }
}
