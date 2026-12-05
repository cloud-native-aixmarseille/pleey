export const FILE_STAGING_CLEANUP_QUEUE = 'file-staging-cleanup-v1';
export const fileStagingCleanupQueue = {
  name: FILE_STAGING_CLEANUP_QUEUE,
  options: {
    policy: 'singleton',
    retryLimit: 5,
    retryDelay: 30,
    retryBackoff: true,
    expireInSeconds: 300,
    retentionSeconds: 3600,
    deleteAfterSeconds: 86400,
  },
} as const;
