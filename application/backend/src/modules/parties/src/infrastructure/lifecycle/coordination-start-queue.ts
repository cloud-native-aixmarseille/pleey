export const COORDINATION_START_QUEUE = 'coordination-start-v1';
export const coordinationStartQueue = {
  name: COORDINATION_START_QUEUE,
  options: {
    retryLimit: 30,
    retryDelay: 1,
    retryBackoff: true,
    retryDelayMax: 30,
    expireInSeconds: 30,
    retentionSeconds: 86400,
    deleteAfterSeconds: 86400,
  },
} as const;
