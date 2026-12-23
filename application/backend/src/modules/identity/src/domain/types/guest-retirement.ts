export interface GuestRetirementOperation {
  readonly userId: string;
  readonly operationId: string;
  readonly generation: number;
}

export interface ExpiringParticipation extends GuestRetirementOperation {
  readonly partyId: string;
  readonly participantId: string;
}
