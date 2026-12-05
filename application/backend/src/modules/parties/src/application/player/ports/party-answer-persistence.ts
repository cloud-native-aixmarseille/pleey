import { PartyAnswerOutcome, PartyCommandKind, PartyRole } from '@pleey/domain/party';
import type { PartyAuthority } from '../../../domain/shared/entities/party-authority.js';
import type { PartyCommandActor } from '../../../domain/shared/entities/party-command-actor.js';
import type { PartyStageCatalogEntry } from '../../../domain/types/shared/entities/party-stage-catalog-entry.js';

export interface SubmitPartyAnswer {
  readonly authority: PartyAuthority;
  readonly actor: Extract<PartyCommandActor, { role: PartyRole.PLAYER }>;
  readonly commandId: string;
  readonly roundExecutionId: string;
  readonly selectedActionId: string;
}
export interface PartyAnswerReceipt {
  readonly kind: PartyCommandKind.ANSWER;
  readonly commandId: string;
  readonly roundExecutionId: string;
  readonly selectedActionId: string;
  readonly revision: number;
}
export interface AcceptedPartyAnswer {
  readonly receipt: PartyAnswerReceipt;
  readonly replayed: boolean;
  /** Server-side projection only. Never return scoring before the round's reveal. */
  readonly projection?: {
    readonly participantId: string;
    readonly previousActionId: string | null;
    readonly selectedActionId: string;
    readonly points: number;
    readonly outcome: PartyAnswerOutcome.CORRECT | PartyAnswerOutcome.INCORRECT;
  };
}
export interface PartyAnswerPersistence {
  /** Played content comes from the authoritative room's immutable cache, never a public payload. */
  acceptBatch(
    inputs: readonly SubmitPartyAnswer[],
    playedStage: PartyStageCatalogEntry | undefined,
  ): Promise<readonly PromiseSettledResult<AcceptedPartyAnswer>[]>;
}
