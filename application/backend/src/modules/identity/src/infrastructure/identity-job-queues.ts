export const PASSWORD_RESET_DELIVERY_QUEUE = 'identity-password-reset-v1';
export const GUEST_RETIREMENT_QUEUE = 'identity-retirement-v1';
export const IDENTITY_MAINTENANCE_QUEUE = 'identity-maintenance-v1';
export const IDENTITY_TRANSFER_QUEUE = 'identity-transfer-v1';

export const identityJobQueues = [
  {
    name: PASSWORD_RESET_DELIVERY_QUEUE,
    options: {
      retryLimit: 8,
      retryDelay: 5,
      retryBackoff: true,
      retryDelayMax: 120,
      expireInSeconds: 60,
      retentionSeconds: 30 * 60,
      deleteAfterSeconds: 24 * 60 * 60,
    },
  },
  {
    name: GUEST_RETIREMENT_QUEUE,
    options: {
      retryLimit: 20,
      retryDelay: 10,
      retryBackoff: true,
      retryDelayMax: 300,
      expireInSeconds: 120,
      retentionSeconds: 7 * 86400,
      deleteAfterSeconds: 86400,
    },
  },
  {
    name: IDENTITY_TRANSFER_QUEUE,
    options: {
      retryLimit: 20,
      retryDelay: 5,
      retryBackoff: true,
      retryDelayMax: 300,
      expireInSeconds: 120,
      retentionSeconds: 86400,
      deleteAfterSeconds: 86400,
    },
  },
  {
    name: IDENTITY_MAINTENANCE_QUEUE,
    options: {
      policy: 'singleton',
      retryLimit: 5,
      retryDelay: 30,
      expireInSeconds: 120,
      retentionSeconds: 3600,
      deleteAfterSeconds: 86400,
    },
  },
] as const;
