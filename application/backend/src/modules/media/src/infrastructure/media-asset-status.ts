import { DatabaseMediaAssetStatus } from '@pleey/backend-database/schema';
import { MediaAssetLifecycleState } from '../domain/processing/media-retention-policy.js';

export const mediaAssetDatabaseStatus: Readonly<Record<MediaAssetLifecycleState, DatabaseMediaAssetStatus>> = {
  [MediaAssetLifecycleState.PENDING]: DatabaseMediaAssetStatus.PENDING,
  [MediaAssetLifecycleState.READY]: DatabaseMediaAssetStatus.READY,
  [MediaAssetLifecycleState.RETIRED]: DatabaseMediaAssetStatus.RETIRED,
  [MediaAssetLifecycleState.DELETING]: DatabaseMediaAssetStatus.DELETING,
};
