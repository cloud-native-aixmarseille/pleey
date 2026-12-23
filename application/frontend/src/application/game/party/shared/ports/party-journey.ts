import type { PartyId, PartyRealtimeCommand, PartyRuntimeNoticeKind } from '@pleey/domain/party';
import type { PartyObservation } from '../../../../../domains/game/party/shared/entities/party-observation';
import type { MediaAccessGrant, MediaAccessRequest } from '../../../../../domains/media/ports/media-access.port';

export type PartyJourneyCommand = PartyRealtimeCommand extends infer T
  ? T extends PartyRealtimeCommand
    ? Omit<T, 'commandId'>
    : never
  : never;
export enum PartyJourneyStatus {
  IDLE = 'idle',
  PREPARING = 'preparing',
  ATTACHING = 'attaching',
  OBSERVING = 'observing',
  RECONNECTING = 'reconnecting',
  UNAVAILABLE = 'unavailable',
  UPDATE_REQUIRED = 'update-required',
}
export interface PartyJourney {
  readonly party: PartyObservation | null;
  readonly status: PartyJourneyStatus;
  readonly canReload: boolean;
  readonly errorMessage: string | null;
  readonly commandErrorMessage: string | null;
  readonly pendingCommand: PartyRealtimeCommand | null;
  readonly uncertain: boolean;
  readonly notice: { readonly id: string; readonly kind: PartyRuntimeNoticeKind } | null;
  consumeNotice(id: string): void;
  readonly controllerGeneration: number;
  join(input: { pin: string; displayName: string; avatarSeed: string; password?: string }): void;
  open(partyId: PartyId): void;
  retryConnection(): void;
  retryCommand(): void;
  send(command: PartyJourneyCommand): Promise<void>;
  close(): void;
  renewMedia(request: MediaAccessRequest): Promise<MediaAccessGrant>;
}
