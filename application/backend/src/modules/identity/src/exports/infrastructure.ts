export {
  AuthenticationModule,
  type AuthenticationModuleConfiguration,
} from '../composition/authentication-module.js';
export type { AuthenticationConfiguration } from '../infrastructure/authentication-configuration.js';
export { NativeAuthenticationProvider } from '../infrastructure/authentication-configuration.js';
export { AuthenticationRequestLimits } from '../infrastructure/authentication-request-limits.js';
export { CapCaptchaAdapter } from '../infrastructure/captcha/cap-captcha-adapter.js';
export type { CaptchaConfig } from '../infrastructure/captcha/captcha-config.token.js';
export { CAPTCHA_CONFIG } from '../infrastructure/captcha/captcha-config.token.js';
export { ValkeyCaptchaStore } from '../infrastructure/captcha/valkey-captcha-store.js';
export { createAuthentication, type NativeAuthentication } from '../infrastructure/create-authentication.js';
export { DrizzleGuestRetirement } from '../infrastructure/drizzle-guest-retirement.js';
export { DrizzleIdentityTransferStore } from '../infrastructure/drizzle-identity-transfer-store.js';
export { DrizzlePasswordResetDelivery } from '../infrastructure/drizzle-password-reset-delivery.js';
export {
  GUEST_RETIREMENT_QUEUE,
  IDENTITY_MAINTENANCE_QUEUE,
  IDENTITY_TRANSFER_QUEUE,
  identityJobQueues,
  PASSWORD_RESET_DELIVERY_QUEUE,
} from '../infrastructure/identity-job-queues.js';
export { identityTransferView } from '../infrastructure/identity-transfer-record.js';
export { NativeAccountAdministration } from '../infrastructure/native-account-administration.js';
export { LINK_INTENT_HEADER } from '../infrastructure/native-linking-guard.js';
export { NativePasswordService } from '../infrastructure/native-password-service.js';
export { DrizzleGuestRepository } from '../infrastructure/repositories/drizzle-guest-repository.js';
export { DrizzleUserRepository } from '../infrastructure/repositories/drizzle-user-repository.js';
export { DicebearAvatarGeneratorAdapter } from '../infrastructure/services/dicebear-avatar-generator-adapter.js';
