export abstract class MediaAssetMaintenance {
  /** References supplied by asset owners prevent retirement. */
  abstract retireUnreferenced(deleteAfter: Date, signal?: AbortSignal): Promise<void>;
  /** Delete only expired eligible assets with none of those references; release their file lease atomically. */
  abstract removeUnreferencedExpired(before: Date, signal?: AbortSignal): Promise<void>;
}
