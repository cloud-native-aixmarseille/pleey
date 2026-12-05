import type { BetterAuthOptions } from 'better-auth';
import { admin, anonymous } from 'better-auth/plugins';
import { defaultAc, userAc } from 'better-auth/plugins/admin/access';
import { v7 as uuidv7 } from 'uuid';

/** Native schema and session policy shared by runtime composition and the official CLI. */
export const authenticationSchemaOptions = {
  user: {
    modelName: 'users',
    fields: { name: 'username' },
    changeEmail: { enabled: true, updateEmailWithoutVerification: true },
    additionalFields: {
      avatarMediaId: { type: 'string', required: false, input: false },
      deletedAt: { type: 'date', required: false, input: false },
    },
  },
  session: {
    modelName: 'authSessions',
    expiresIn: 7 * 24 * 60 * 60,
    updateAge: 24 * 60 * 60,
    cookieCache: { enabled: false },
    // Native clients refresh with POST and receive the renewed cookie. Server-side guards remain read-only.
    deferSessionRefresh: true,
  },
  account: { modelName: 'authAccounts' },
  verification: { modelName: 'authVerifications' },
  rateLimit: {
    enabled: true,
    storage: 'database',
    modelName: 'authRateLimits',
    window: 10,
    max: 1000,
    // Shared venue bursts are bounded separately from targeted account guessing.
    customRules: {
      '/sign-in/anonymous': { window: 60, max: 400 },
      '/sign-in/email': { window: 60, max: 600 },
      '/sign-up/email': { window: 60, max: 600 },
      '/change-password': { window: 60, max: 600 },
      '/change-email': { window: 60, max: 600 },
      '/request-password-reset': { window: 60, max: 300 },
    },
  },
  advanced: { database: { generateId: 'uuid' } },
  plugins: [
    anonymous({ disableDeleteAnonymousUser: true, generateName: () => `guest-${uuidv7()}` }),
    admin({
      roles: {
        user: userAc,
        admin: defaultAc.newRole({
          user: ['create', 'list', 'set-role', 'ban', 'get'],
          session: ['list', 'revoke', 'delete'],
        }),
      },
    }),
  ],
} satisfies BetterAuthOptions;
