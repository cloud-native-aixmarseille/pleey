export interface PartySourceSettlement {
  readonly operationId: string;
  readonly installationId: string;
  readonly partyId: string;
  readonly workerInstanceId: string;
  readonly sourceGeneration: number;
  readonly settled: boolean;
}
