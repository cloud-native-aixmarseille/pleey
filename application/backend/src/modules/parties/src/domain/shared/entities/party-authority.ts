/** Identifies one acquisition by one process incarnation, never a deployment or Pod name. */
export interface PartyAuthority {
  readonly partyId: string;
  readonly workerInstanceId: string;
  readonly generation: number;
  readonly leaseToken: string;
}
