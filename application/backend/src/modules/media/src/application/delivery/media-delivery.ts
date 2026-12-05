import type { FileRange, FileReadGrant, FileReadOperation } from '@pleey/backend-file-storage/contracts';
import type { UserId } from '@pleey/domain/identity';
import type { MediaDeliveryScope } from '@pleey/domain/media';

export interface MediaReadRequest {
  readonly assetId: string;
  readonly userId: UserId;
  readonly scope: MediaDeliveryScope;
  readonly partyId?: string;
}
export abstract class MediaReadAccess {
  abstract authorize(request: MediaReadRequest): Promise<void>;
}
export interface MediaFileDelivery {
  readonly size: number;
  readonly mimeType: string;
  readonly grant: FileReadGrant | null;
  read(range: FileRange | undefined, signal: AbortSignal): AsyncIterable<Uint8Array>;
}
export abstract class MediaFiles {
  abstract open(assetId: string, operation: FileReadOperation): Promise<MediaFileDelivery>;
}
