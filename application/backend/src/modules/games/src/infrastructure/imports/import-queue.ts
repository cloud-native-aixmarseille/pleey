export const IMPORT_QUEUE = 'content-import-v1';
export const IMPORT_FAILURE_QUEUE = 'content-import-failure-v1';
export const importFailureQueue = {
  name: IMPORT_FAILURE_QUEUE,
  options: {
    retryLimit: 10,
    retryDelay: 30,
    retryBackoff: true,
    expireInSeconds: 60,
    retentionSeconds: 1209600,
    deleteAfterSeconds: 86400,
  },
} as const;
export const importQueue = {
  name: IMPORT_QUEUE,
  options: {
    deadLetter: IMPORT_FAILURE_QUEUE,
    retryLimit: 5,
    retryDelay: 30,
    retryBackoff: true,
    expireInSeconds: 300,
    retentionSeconds: 1209600,
    deleteAfterSeconds: 86400,
  },
} as const;

export const IMPORT_MAINTENANCE_QUEUE = 'content-import-maintenance-v1';
export const importMaintenanceQueue = {
  name: IMPORT_MAINTENANCE_QUEUE,
  options: {
    retryLimit: 5,
    retryDelay: 30,
    retryBackoff: true,
    expireInSeconds: 300,
    retentionSeconds: 86400,
    deleteAfterSeconds: 86400,
  },
} as const;
