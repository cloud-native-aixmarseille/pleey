export interface GuestRetirementOperation {
  readonly userId: string;
  readonly operationId: string;
  readonly generation: number;
}

export interface ExpiringParticipation extends GuestRetirementOperation {
  readonly partyId: string;
  readonly participantId: string;
}

export const GuestRetirementProvider = Symbol('GuestRetirement');
export interface GuestRetirement {
  /** Atomically records eligible intent and durable delivery; callers cannot supply eligibility. */
  acceptCandidates(limit: number): Promise<number>;
  reconcilePending(limit: number): Promise<void>;
  pending(operation: GuestRetirementOperation): Promise<readonly ExpiringParticipation[] | null>;
  finish(operation: GuestRetirementOperation): Promise<void>;
}

export const AnonymousParticipationExpiryProvider = Symbol('AnonymousParticipationExpiry');
export interface AnonymousParticipationExpiry {
  /** Executes through the current authoritative party lane, with durable replay protection. */
  execute(participation: ExpiringParticipation, signal?: AbortSignal): Promise<void>;
}
