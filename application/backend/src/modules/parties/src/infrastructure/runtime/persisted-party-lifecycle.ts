import type { parties, roundExecutions } from '@pleey/backend-database/schema';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { PartyRoundState, PartyRuntimePhase, type PartyStageId } from '@pleey/domain/party';
import type { PartyRuntimeContext } from '../../domain/shared/entities/party-runtime-context.js';
import type { PlayedPartyContent } from '../../domain/shared/entities/played-party-content.js';

export function persistedPartyLifecycle(
  party: Pick<typeof parties.$inferSelect, 'phase'>,
  round: typeof roundExecutions.$inferSelect | null,
  content: PlayedPartyContent | null,
): PartyRuntimeContext {
  const phase = party.phase;
  const stage = content?.stages.find((stage) => stage.id === round?.stageId);
  const base = {
    totalStages: content?.stages.length ?? 0,
    stageEndsAtEpochMs: round?.closesAt?.getTime() ?? null,
    stageRemainingDurationMs: round?.remainingMs ?? null,
    stageTimeLimitSeconds: stage?.timeLimitSeconds ?? null,
  };
  if (phase === PartyRuntimePhase.LOBBY) return { lifecycle: { ...base, phase, stageId: null, stagePosition: null } };
  if (phase === PartyRuntimePhase.ENDED)
    return {
      lifecycle: {
        ...base,
        phase,
        stageId: (round?.stageId as PartyStageId) ?? null,
        stagePosition: round?.stagePosition ?? null,
      },
    };
  if (!round || !stage || (phase !== PartyRuntimePhase.STAGE && phase !== PartyRuntimePhase.RESULT))
    throw new OperationalError('PARTY_RECONSTRUCTION_INVALID');
  const lifecycle = {
    ...base,
    stageId: stage.id,
    stagePosition: round.stagePosition,
    ...(round.state === PartyRoundState.READING
      ? {
          reading: {
            endsAtEpochMs: round.readingEndsAt?.getTime() ?? null,
            remainingDurationMs: round.readingRemainingMs ?? 0,
          },
        }
      : {}),
  };
  return phase === PartyRuntimePhase.STAGE
    ? { lifecycle: { ...lifecycle, phase } }
    : { lifecycle: { ...lifecycle, phase } };
}
