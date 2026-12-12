export interface PartyOwnershipObservation {
  readonly workerInstanceId: string | null;
  readonly generation: number;
  /** True for either a current lease or an unexpired destination reservation. */
  readonly occupied: boolean;
}
