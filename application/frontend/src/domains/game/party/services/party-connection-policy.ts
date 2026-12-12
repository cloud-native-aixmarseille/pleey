import {
  PARTY_RUNTIME_NOTICE_KINDS,
  PartyConnectionIntent,
  type PartyConnectionRequest,
  PartyRoundState,
  PartyRuntimePhase,
  PartyStatus,
} from '@pleey/domain/party';
import { PartyExecutionUnavailableError } from '../shared/errors/party-execution-unavailable-error';

export type PartyEntryIntent =
  | {
      readonly kind: PartyConnectionIntent.JOIN;
      readonly pin: string;
      readonly displayName: string;
      readonly avatarSeed: string;
      readonly password?: string;
    }
  | { readonly kind: PartyConnectionIntent.REATTACH; readonly partyId: string };
export interface PreparedPartyConnection {
  readonly identitySessionId: string;
  readonly request: PartyConnectionRequest;
}
interface ObservedPartyProgress {
  readonly partyId: string;
  readonly phase: string;
  readonly position: number;
  readonly roundId: string;
}

export class PartyConnectionPolicy {
  retryAttachment(error: unknown): boolean {
    return error instanceof PartyExecutionUnavailableError;
  }

  retryDelay(attempt: number): number {
    return Math.min(2000, 250 * 2 ** Math.min(attempt, 3));
  }
  isTimedPlay(current: { readonly status: string; readonly roundState: string } | null, previous: boolean): boolean {
    // Losing the connection cannot prove that the timed round has ended.
    return current
      ? current.status === PartyStatus.ACTIVE &&
          (current.roundState === PartyRoundState.READING || current.roundState === PartyRoundState.OPEN)
      : previous;
  }

  progressNotice(previous: ObservedPartyProgress | null, next: ObservedPartyProgress) {
    if (!previous || previous.partyId !== next.partyId) return null;
    if (next.phase === PartyRuntimePhase.LOBBY && previous.phase !== PartyRuntimePhase.LOBBY)
      return PARTY_RUNTIME_NOTICE_KINDS.RewindParty;
    if (previous.roundId && next.roundId && previous.roundId !== next.roundId) {
      if (next.position < previous.position) return PARTY_RUNTIME_NOTICE_KINDS.RewindStage;
      if (next.position === previous.position) return PARTY_RUNTIME_NOTICE_KINDS.RestartStage;
    }
    return null;
  }

  reconnect(attachment: PreparedPartyConnection): PartyEntryIntent {
    return { kind: PartyConnectionIntent.REATTACH, partyId: attachment.request.partyId };
  }
  connected(attachment: PreparedPartyConnection): PreparedPartyConnection {
    const { password: _password, ...request } = attachment.request;
    return { ...attachment, request };
  }
}
