import { AppConfigurationError, AppEnvironment } from '@pleey/backend-configuration';
import { Capability } from '@pleey/domain/capabilities';
import type { AuthenticationConfiguration } from '../infrastructure/authentication-configuration.js';
import type { CaptchaConfig } from '../infrastructure/captcha/captcha-config.token.js';

export class IdentityConfiguration {
  constructor(private readonly environment: AppEnvironment) {}

  read(capabilities: { readonly captcha: boolean }): {
    authentication: AuthenticationConfiguration;
    captcha: CaptchaConfig | null;
  } {
    let publicUrl: URL;
    try {
      publicUrl = new URL(this.environment.getRequiredString('FRONTEND_URL'));
    } catch {
      throw new AppConfigurationError('FRONTEND_URL must be an HTTP(S) origin');
    }
    if (
      !['http:', 'https:'].includes(publicUrl.protocol) ||
      publicUrl.username ||
      publicUrl.password ||
      publicUrl.pathname !== '/' ||
      publicUrl.search ||
      publicUrl.hash
    )
      throw new AppConfigurationError('FRONTEND_URL must be an HTTP(S) origin without credentials or a path');
    if (this.environment.getBooleanOrDefault('FRONTEND_REQUIRE_HTTPS', true) && publicUrl.protocol !== 'https:')
      throw new AppConfigurationError('FRONTEND_URL must use HTTPS');
    const secret = this.environment.getRequiredString('BETTER_AUTH_SECRET');
    if (Buffer.byteLength(secret, 'utf8') < 32)
      throw new AppConfigurationError('BETTER_AUTH_SECRET must contain at least 32 bytes');
    const resetMinutes = this.environment.has('PASSWORD_RESET_TOKEN_LIFETIME_MINUTES')
      ? this.environment.getPositiveInteger('PASSWORD_RESET_TOKEN_LIFETIME_MINUTES')
      : 30;
    return {
      authentication: {
        publicOrigin: publicUrl.origin,
        trustedOrigins: [publicUrl.origin],
        secret,
        resetTokenLifetimeSeconds: resetMinutes * 60,
      },
      captcha: capabilities[Capability.CAPTCHA] ? this.captcha() : null,
    };
  }

  private captcha(): CaptchaConfig {
    const secret = this.environment.getRequiredString('CAP_SECRET');
    if (Buffer.byteLength(secret, 'utf8') < 32)
      throw new AppConfigurationError('CAP_SECRET must contain at least 32 bytes');
    const valkeyUrl = this.environment.getRequiredString('VALKEY_URL');
    let parsed: URL;
    try {
      parsed = new URL(valkeyUrl);
    } catch {
      throw new AppConfigurationError('VALKEY_URL must be a valid redis:// or rediss:// URL');
    }
    if (!['redis:', 'rediss:'].includes(parsed.protocol) || !parsed.hostname)
      throw new AppConfigurationError('VALKEY_URL must use redis:// or rediss:// with a hostname');
    return { secret, valkeyUrl };
  }
}
