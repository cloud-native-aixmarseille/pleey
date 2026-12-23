export const DATABASE_MAINTENANCE_QUEUE = 'database-maintenance-v1';
export const databaseMaintenanceQueue = {
  name: DATABASE_MAINTENANCE_QUEUE,
  options: {
    policy: 'singleton',
    retryLimit: 5,
    retryDelay: 30,
    expireInSeconds: 120,
    retentionSeconds: 3600,
    deleteAfterSeconds: 86400,
  },
} as const;
