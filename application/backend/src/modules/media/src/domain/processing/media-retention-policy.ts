export enum MediaAssetLifecycleState {
  PENDING = 'pending',
  READY = 'ready',
  RETIRED = 'retired',
  DELETING = 'deleting',
}

/** Persistent adapters translate these lifecycle criteria into bounded, locked queries. */
export const MEDIA_RETENTION = {
  gracePeriodMs: 24 * 60 * 60 * 1000,
  retireFrom: [MediaAssetLifecycleState.READY],
  removeFrom: [MediaAssetLifecycleState.PENDING, MediaAssetLifecycleState.RETIRED, MediaAssetLifecycleState.DELETING],
} as const;

export function mediaDeletionDeadline(now: Date): Date {
  return new Date(now.getTime() + MEDIA_RETENTION.gracePeriodMs);
}
