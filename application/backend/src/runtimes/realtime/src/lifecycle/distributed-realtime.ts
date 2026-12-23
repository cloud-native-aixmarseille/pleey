import { randomInt } from 'node:crypto';
import { matchMaker, ServerError } from '@colyseus/core';
import type {
  PartyExecutionLookup,
  PartyExecutionRetirement,
  PartyReattachmentReadiness,
  PartyRecoveryRequests,
  PartyTransferPersistence,
  WorkerInstancePersistence,
} from '@pleey/backend-parties/application';
import { WorkerInstancePolicy, WorkerPressurePolicy } from '@pleey/backend-parties/domain';
import type { PartyTransfer, WorkerInstance } from '@pleey/backend-parties/lifecycle';
import { GameErrorCode } from '@pleey/domain/errors';
import type { DistributedRealtimeConfiguration } from '../configuration/distributed-realtime-configuration.js';
import type { DistributedRoomContext } from './distributed-room-context.js';

/** Process resources and native SDK mapping, never a second room registry. */
export class DistributedRealtime implements DistributedRoomContext {
  private worker: WorkerInstance | null = null;
  private readonly roomResources = new Set<{ partyId: string; roomId: string; connections: () => number }>();
  readonly publicAddress: string;

  constructor(
    readonly workerInstanceId: string,
    readonly installationId: string,
    readonly configuration: DistributedRealtimeConfiguration,
    readonly workers: WorkerInstancePersistence,
    readonly transfers: PartyTransferPersistence,
    readonly readiness: PartyReattachmentReadiness,
    readonly executions: PartyExecutionLookup,
    readonly recovery: PartyRecoveryRequests,
    readonly retirement: PartyExecutionRetirement,
    private readonly policy: WorkerInstancePolicy,
    private readonly pressure: WorkerPressurePolicy,
  ) {
    this.publicAddress = `${new URL(configuration.publicOrigin).host}/realtime/workers/${workerInstanceId}`;
  }
  get acceptsPlacement() {
    return this.policy.acceptsPlacement(this.worker);
  }
  get hasRoomResources() {
    return this.roomResources.size > 0;
  }
  get isReady() {
    return this.worker?.routeReady === true;
  }

  async inspectCapacity() {
    const rooms = await matchMaker.query({ name: 'party', processId: matchMaker.processId });
    const demands = rooms.map((room) => ({
      partyId: room.metadata?.partyId ?? null,
      roomId: room.roomId,
      connections: Math.max(room.clients, room.metadata?.reservedConnections ?? 0),
    }));
    for (const resource of this.roomResources) {
      const observed = demands.find((room) => room.roomId === resource.roomId);
      if (observed) {
        observed.partyId = resource.partyId;
        observed.connections = Math.max(observed.connections, resource.connections());
      } else demands.push({ partyId: resource.partyId, roomId: resource.roomId, connections: resource.connections() });
    }
    return {
      parties: Math.max(matchMaker.stats.local.roomCount, demands.length),
      connections: Math.max(
        matchMaker.stats.local.ccu,
        demands.reduce((sum, room) => sum + room.connections, 0),
      ),
      rooms: demands,
      maximumParties: this.configuration.maximumParties,
      maximumConnections: this.configuration.maximumConnections,
      available: this.acceptsPlacement,
    };
  }

  hasPartyResources(partyId: string): boolean {
    return [...this.roomResources].some((resource) => resource.partyId === partyId);
  }
  trackRoom(partyId: string, roomId: string, connections: () => number, preparation: PartyTransfer | null): () => void {
    // Reserve synchronously before native asynchronous creation, including IPC fallback and simultaneous preparations.
    const capacity = this.localCapacity();
    if (
      !this.policy.acceptsCapacity(capacity, connections()) ||
      (this.pressure.selective(preparation) && !this.pressure.acceptsDestination(capacity, connections()))
    )
      throw new ServerError(503, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
    const resource = { partyId, roomId, connections };
    this.roomResources.add(resource);
    return () => {
      this.roomResources.delete(resource);
    };
  }
  assertConnectionCapacity(): void {
    if (!this.policy.withinCapacity(this.localCapacity()))
      throw new ServerError(503, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
  }
  reserveRoom(roomId: string, connections: number, preparation: PartyTransfer): void {
    const capacity = this.localCapacity(roomId);
    if (
      !this.hasRoom(roomId) ||
      !this.policy.acceptsCapacity(capacity, connections) ||
      (this.pressure.selective(preparation) && !this.pressure.acceptsDestination(capacity, connections))
    )
      throw new ServerError(503, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
  }
  async reserveDestination(operationId: string, connections: number): Promise<void> {
    const transfer = await this.transfers.read(operationId);
    if (!transfer?.destinationRoomId) throw new ServerError(503, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
    await matchMaker.remoteRoomCall(transfer.destinationRoomId, 'reservePreparation', [operationId, connections], 5000);
  }
  private hasRoom(roomId: string): boolean {
    return [...this.roomResources].some((resource) => resource.roomId === roomId);
  }
  private localCapacity(excludedRoomId?: string) {
    const resources = [...this.roomResources];
    const excluded = resources.find((resource) => resource.roomId === excludedRoomId);
    const remaining = resources.filter((resource) => resource !== excluded);
    return {
      parties: remaining.length,
      connections: Math.max(
        matchMaker.stats.local.ccu - (excluded?.connections() ?? 0),
        remaining.reduce((sum, resource) => sum + resource.connections(), 0),
      ),
      maximumParties: this.configuration.maximumParties,
      maximumConnections: this.configuration.maximumConnections,
    };
  }
  async bind(platformReference: string) {
    this.worker = await this.workers.register({
      id: this.workerInstanceId,
      installationId: this.installationId,
      platformReference,
      processId: matchMaker.processId,
      releaseId: this.configuration.coordination.buildId,
      publicAddress: this.publicAddress,
    });
    return this.worker;
  }
  async refresh() {
    this.worker = await this.workers.read(this.installationId, this.workerInstanceId);
    return this.worker;
  }
  async selectProcess(_name: string, options: { preparationOperationId?: string; reservedConnections?: number }) {
    const [workers, processes, rooms, transfer] = await Promise.all([
      this.workers.listUnsettled(this.installationId),
      matchMaker.stats.fetchAll(),
      matchMaker.query({ name: 'party' }),
      options.preparationOperationId ? this.transfers.read(options.preparationOperationId) : null,
    ]);
    const eligible = workers.filter(
      (worker) => this.policy.acceptsPlacement(worker) && worker.id !== transfer?.sourceWorkerInstanceId,
    );
    const candidates = processes
      .map((candidate) => {
        const resident = rooms.filter((room) => room.processId === candidate.processId);
        // Native process counters are throttled. Room listings already include
        // completed preparations and their seats before clients reconnect.
        return {
          ...candidate,
          roomCount: Math.max(candidate.roomCount, resident.length),
          connections: Math.max(
            candidate.ccu,
            resident.reduce((sum, room) => sum + Math.max(room.clients, room.metadata?.reservedConnections ?? 0), 0),
          ),
        };
      })
      .filter(
        (candidate) =>
          eligible.some((worker) => worker.processId === candidate.processId) &&
          this.policy.acceptsCapacity(
            {
              parties: candidate.roomCount,
              connections: candidate.connections,
              maximumParties: this.configuration.maximumParties,
              maximumConnections: this.configuration.maximumConnections,
            },
            options.reservedConnections ?? 1,
          ) &&
          (!this.pressure.selective(transfer) ||
            this.pressure.acceptsDestination(
              {
                parties: candidate.roomCount,
                connections: candidate.connections,
                maximumParties: this.configuration.maximumParties,
                maximumConnections: this.configuration.maximumConnections,
              },
              options.reservedConnections ?? 1,
            )),
      );
    if (!candidates.length) throw new ServerError(503, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
    if (candidates.length === 1) return candidates[0].processId;
    // Two independent creators must not all follow the same stale global minimum.
    // Native room creation still rechecks the local capacity reservation.
    const first = randomInt(candidates.length);
    const second = (first + 1 + randomInt(candidates.length - 1)) % candidates.length;
    return [candidates[first], candidates[second]].sort(
      (left, right) => left.connections - right.connections || left.roomCount - right.roomCount,
    )[0].processId;
  }
}
