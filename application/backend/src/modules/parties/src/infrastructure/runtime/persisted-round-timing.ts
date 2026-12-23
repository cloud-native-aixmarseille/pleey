import type { PartyRoundTiming } from '../../domain/host/services/host-party-command-policy.js';

/** Converts core timer decisions to their native PostgreSQL representation. */
export function persistedRoundTiming(timing: PartyRoundTiming) {
  return {
    state: timing.state,
    readingEndsAt: timing.readingEndsAtMs === null ? null : new Date(timing.readingEndsAtMs),
    readingRemainingMs: timing.readingRemainingMs,
    openedAt: timing.openedAtMs === null ? null : new Date(timing.openedAtMs),
    closesAt: timing.closesAtMs === null ? null : new Date(timing.closesAtMs),
    remainingMs: timing.remainingMs,
  };
}
