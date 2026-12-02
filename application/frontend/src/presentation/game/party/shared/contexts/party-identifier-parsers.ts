import type { PartyId, PartyPin, PartyStageId } from '@pleey/domain/party';

export interface PartyIdParser {
  parseOrNull(value: unknown): PartyId | null;
}

export interface PartyPinParser {
  parseOrNull(value: unknown): PartyPin | null;
}

export interface PartyStageIdParser {
  parseOrNull(value: unknown): PartyStageId | null;
}
