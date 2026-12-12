import type {
  PartyExecutionRetirement,
  PartyReattachmentReadiness,
  PartyTransferPersistence,
  WorkerInstancePersistence,
} from '@pleey/backend-parties/application';
import type { PartyTransfer } from '@pleey/backend-parties/lifecycle';

/** Per-process infrastructure context; durable authority remains behind the parties ports. */
export interface DistributedRoomContext {
  readonly workerInstanceId: string;
  readonly installationId: string;
  readonly workers: WorkerInstancePersistence;
  readonly transfers: PartyTransferPersistence;
  readonly readiness: PartyReattachmentReadiness;
  readonly retirement: PartyExecutionRetirement;
  trackRoom(partyId: string, roomId: string, connections: () => number, preparation: PartyTransfer | null): () => void;
  assertConnectionCapacity(): void;
  reserveRoom(roomId: string, connections: number, preparation: PartyTransfer): void;
  reserveDestination(operationId: string, connections: number): Promise<void>;
}
