import type { PartyRoundState, PartyRuntimePhase } from '@pleey/domain/party';

interface PartyMediaAccessFacts {
  readonly hostId: string;
  readonly phase: PartyRuntimePhase;
  readonly roundState: PartyRoundState | null;
  readonly currentAssetId: string | null;
}
export abstract class PartyMediaAccessReader {
  abstract read(partyId: string): Promise<PartyMediaAccessFacts | null>;
}
