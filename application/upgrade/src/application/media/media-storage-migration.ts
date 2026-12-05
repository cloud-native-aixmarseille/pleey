import type { Media, MediaProcessingOutput } from '@pleey/backend-media/contracts';
import type { MediaProcessingPurpose } from '@pleey/domain/media';
export enum MediaStorageMigrationFailure {
  INVALID_SOURCE = 'MEDIA_MIGRATION_INVALID_SOURCE',
}
interface MediaStorageMigrationInput {
  readonly purpose: MediaProcessingPurpose;
  readonly sourceSha256: string;
  readonly source:
    | { readonly kind: MediaUpgradeSourceKind.ORIGINAL; readonly media: Media }
    | { readonly kind: MediaUpgradeSourceKind.PUBLISHED; readonly output: MediaProcessingOutput };
}
export enum MediaUpgradeSourceKind {
  ORIGINAL = 'original',
  PUBLISHED = 'published',
}
export abstract class MediaStorageMigration {
  abstract reconcile(signal: AbortSignal): Promise<void>;
  abstract pending(): Promise<readonly string[]>;
  abstract begin(id: string): Promise<MediaStorageMigrationInput | null>;
  abstract publish(id: string, sourceSha256: string, output: MediaProcessingOutput): Promise<void>;
  abstract fail(id: string, reason: MediaStorageMigrationFailure): Promise<void>;
}
