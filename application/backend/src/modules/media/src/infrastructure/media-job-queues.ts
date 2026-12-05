export const MEDIA_CLEANUP_QUEUE = 'media-cleanup-v1';
export const MEDIA_PROCESSING_QUEUE = 'media-processing-v1';
export const MEDIA_PROCESSING_FAILURE_QUEUE = 'media-processing-failure-v1';
export const MEDIA_PROCESSING_MAINTENANCE_QUEUE = 'media-processing-maintenance-v1';
export const mediaJobQueues = [
  {
    name: MEDIA_PROCESSING_FAILURE_QUEUE,
    options: {
      retryLimit: 10,
      retryDelay: 30,
      retryBackoff: true,
      expireInSeconds: 60,
      retentionSeconds: 1209600,
      deleteAfterSeconds: 86400,
    },
  },
  {
    name: MEDIA_PROCESSING_QUEUE,
    options: {
      deadLetter: MEDIA_PROCESSING_FAILURE_QUEUE,
      retryLimit: 5,
      retryDelay: 30,
      retryBackoff: true,
      expireInSeconds: 600,
      retentionSeconds: 1209600,
      deleteAfterSeconds: 86400,
    },
  },
  {
    name: MEDIA_PROCESSING_MAINTENANCE_QUEUE,
    options: {
      retryLimit: 5,
      retryDelay: 30,
      retryBackoff: true,
      expireInSeconds: 300,
      retentionSeconds: 86400,
      deleteAfterSeconds: 86400,
    },
  },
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
