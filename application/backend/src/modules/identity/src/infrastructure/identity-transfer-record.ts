import type { identityTransfers } from '@pleey/backend-database/schema';
import {
  IdentityTransferChoice,
  IdentityTransferConflictKind,
  IdentityTransferEffectKind,
  IdentityTransferState,
} from '@pleey/domain/identity';
import { z } from 'zod';
import type { IdentityTransferView, TransferConsent, TransferEffect } from '../domain/types/identity-transfer.js';

const participation = z.object({
  id: z.uuid(),
  partyId: z.uuid(),
  activePlayerClaim: z.boolean(),
  controllerGeneration: z.number().int().nonnegative(),
});
const consent = z.object({
  conflict: z.object({
    kind: z.enum(IdentityTransferConflictKind),
    source: participation,
    target: participation,
  }),
  choice: z.enum([IdentityTransferChoice.KEEP_ACCOUNT, IdentityTransferChoice.LEAVE_OTHER_PARTY]).nullable(),
}) satisfies z.ZodType<TransferConsent>;
const effect = z.object({
  kind: z.enum(IdentityTransferEffectKind),
  participantId: z.uuid(),
  partyId: z.uuid(),
}) satisfies z.ZodType<TransferEffect>;
const state = z.enum(IdentityTransferState);

export function identityTransferView(record: typeof identityTransfers.$inferSelect): IdentityTransferView {
  return {
    id: record.id,
    state: state.parse(record.state),
    generation: record.generation,
    expiresAt: record.expiresAt,
    consent: record.consent === null ? null : consent.parse(record.consent),
    committedEffects: z.array(effect).parse(record.committedEffects),
  };
}
