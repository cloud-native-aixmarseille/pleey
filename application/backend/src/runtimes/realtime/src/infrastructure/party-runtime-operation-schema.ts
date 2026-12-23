import { IdentityTransferActionKind } from '@pleey/backend-identity/api';
import { PartyRuntimeOperationKind } from '@pleey/backend-parties/application';
import { z } from 'zod';

const generation = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const participation = z.object({
  id: z.uuid(),
  partyId: z.uuid(),
  activePlayerClaim: z.boolean(),
  controllerGeneration: z.number().int().nonnegative(),
});

export const partyRuntimeOperationSchema = z.discriminatedUnion('kind', [
  z.object({ version: z.literal(1), kind: z.literal(PartyRuntimeOperationKind.ACTIVATE), partyId: z.uuid() }),
  z.object({
    version: z.literal(1),
    kind: z.literal(PartyRuntimeOperationKind.RETIRE),
    operation: z.object({
      userId: z.uuid(),
      operationId: z.uuid(),
      generation,
      partyId: z.uuid(),
      participantId: z.uuid(),
    }),
  }),
  z.object({
    version: z.literal(1),
    kind: z.literal(PartyRuntimeOperationKind.TRANSFER),
    operation: z.object({
      transferId: z.uuid(),
      generation,
      sourceUserId: z.uuid(),
      targetUserId: z.uuid(),
      kind: z.enum(IdentityTransferActionKind),
      source: participation,
      target: participation.nullable(),
    }),
  }),
]);
