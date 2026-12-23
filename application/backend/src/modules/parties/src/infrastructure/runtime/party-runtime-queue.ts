export const PARTY_RUNTIME_QUEUE = 'party-runtime-v1';
export const partyRuntimeQueue = {
  name: PARTY_RUNTIME_QUEUE,
  options: {
    retryLimit: 20,
    retryDelay: 1,
    retryBackoff: true,
    retryDelayMax: 30,
    expireInSeconds: 30,
    retentionSeconds: 86400,
    deleteAfterSeconds: 86400,
  },
} as const;
