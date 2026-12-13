import { WorkerAdmissionState, WorkerControlAction } from '@pleey/backend-parties/lifecycle';
import { z } from 'zod';

export const workerSchema = z.object({
  id: z.uuid(),
  installationId: z.uuid(),
  platformReference: z.string().min(1).max(256),
  processId: z.string().min(1).max(128),
  releaseId: z.string().min(1).max(128),
  publicAddress: z.string().max(512),
  generation: z.number().int().positive(),
  admission: z.enum(WorkerAdmissionState),
  drainId: z.uuid().nullable(),
  routeReady: z.boolean(),
});
export const workerObservationSchema = z.object({
  installationId: z.uuid(),
  workerInstanceId: z.uuid(),
  processId: z.string().min(1).max(128),
  publicAddress: z.string().max(512),
  releaseId: z.string().min(1).max(128),
  worker: workerSchema.nullable(),
  statistics: z.object({
    parties: z.number().int().nonnegative(),
    connections: z.number().int().nonnegative(),
    rooms: z
      .array(
        z.object({
          partyId: z.uuid().nullable(),
          roomId: z.string().min(1).max(128),
          connections: z.number().int().nonnegative(),
        }),
      )
      .max(10000),
    maximumParties: z.number().int().positive(),
    maximumConnections: z.number().int().positive(),
    available: z.boolean(),
  }),
});
export const workerSettlementSchema = z
  .object({
    workerInstanceId: z.uuid(),
    operationId: z.uuid(),
    generation: z.number().int().positive(),
    residentRooms: z.number().int().nonnegative(),
    pendingSeats: z.number().int().nonnegative(),
    pendingMutations: z.number().int().nonnegative(),
    pendingPublications: z.number().int().nonnegative(),
    ownedParties: z.number().int().nonnegative(),
  })
  .nullable();
export const sourceSettlementSchema = z.object({
  operationId: z.uuid(),
  installationId: z.uuid(),
  partyId: z.uuid(),
  workerInstanceId: z.uuid(),
  sourceGeneration: z.number().int().nonnegative(),
  settled: z.boolean(),
});
export class WorkerControlCodec {
  // Executed via `docker exec` / `kubectl exec` inside the realtime worker container, so this
  // path must match @pleey/backend-realtime's build output (src/commands/lifecycle.ts ->
  // dist/commands/lifecycle.js) and the worker image's node_modules layout.
  private static readonly realtimeEntrypoint = 'node_modules/@pleey/backend-realtime/dist/commands/lifecycle.js';
  inspect(): readonly string[] {
    return ['node', WorkerControlCodec.realtimeEntrypoint, 'inspect'];
  }
  command(input: { action: WorkerControlAction } & Record<string, unknown>): readonly string[] {
    return ['node', WorkerControlCodec.realtimeEntrypoint, 'lifecycle', JSON.stringify(input)];
  }
}
