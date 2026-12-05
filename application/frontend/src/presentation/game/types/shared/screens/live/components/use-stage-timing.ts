import { PartyRoundState, PartyStatus } from '@pleey/domain/party';
import { useEffect, useState } from 'react';
import type { PartyObservation } from '../../../../../../../domains/game/party/shared/entities/party-observation';
import { PartyRuntimePhase } from '../../../../../../../domains/game/party/shared/entities/party-runtime-context';

const COUNTDOWN_TICK_INTERVAL_MS = 250;

export function useStageTiming(party: PartyObservation) {
  const lifecycle = party.context?.lifecycle;
  const phase = lifecycle?.phase;
  const stageEndsAtEpochMs = lifecycle?.stageEndsAtEpochMs ?? null;
  const [, setNowEpochMs] = useState(() => Date.now());
  const nowEpochMs = Date.now();

  useEffect(() => {
    if (phase !== PartyRuntimePhase.STAGE || party.status !== PartyStatus.ACTIVE) return;

    const tick = () => setNowEpochMs(Date.now());
    const intervalId = stageEndsAtEpochMs === null ? undefined : window.setInterval(tick, COUNTDOWN_TICK_INTERVAL_MS);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [phase, party.status, stageEndsAtEpochMs]);

  const totalDurationMs = lifecycle?.stageTimeLimitSeconds ? lifecycle.stageTimeLimitSeconds * 1_000 : null;
  const isReading = phase === PartyRuntimePhase.STAGE && party.roundState === PartyRoundState.READING;
  let remainingDurationMs: number | null = null;

  if (phase === PartyRuntimePhase.STAGE) {
    if (party.status === PartyStatus.PAUSED) {
      remainingDurationMs = lifecycle?.stageRemainingDurationMs ?? null;
    } else if (party.status === PartyStatus.ACTIVE && stageEndsAtEpochMs !== null && totalDurationMs !== null) {
      remainingDurationMs = Math.max(0, Math.min(totalDurationMs, stageEndsAtEpochMs - nowEpochMs));
    }
  }

  return { isReading, remainingDurationMs, totalDurationMs };
}
