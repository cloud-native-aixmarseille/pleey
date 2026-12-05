import type { PartyActionId, PartyStageId } from '@pleey/domain/party';

interface PartyStageActionCatalogEntry {
  readonly booleanValue?: boolean;
  readonly id: PartyActionId;
  readonly isCorrect: boolean;
  readonly text: string;
}
interface PartyStageMediaCatalogEntry {
  readonly id?: string;
  readonly legacyId?: string;
  readonly mimeType: string;
  readonly uri: string;
}
export interface PartyStageCatalogEntry {
  readonly actions: readonly PartyStageActionCatalogEntry[];
  readonly preserveActionOrder?: boolean;
  readonly id: PartyStageId;
  readonly media?: PartyStageMediaCatalogEntry | null;
  readonly points: number;
  readonly stagePosition: number;
  readonly timeLimitSeconds: number;
  readonly text: string;
}
