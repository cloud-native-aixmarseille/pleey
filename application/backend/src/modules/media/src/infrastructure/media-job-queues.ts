export const MEDIA_CLEANUP_QUEUE = 'media-cleanup-v1';
export const mediaJobQueues = [
  {
    name: MEDIA_CLEANUP_QUEUE,
    options: {
      policy: 'singleton',
      retryLimit: 3,
      retryDelay: 30,
      expireInSeconds: 300,
      retentionSeconds: 3600,
      deleteAfterSeconds: 86400,
    },
  },
] as const;
