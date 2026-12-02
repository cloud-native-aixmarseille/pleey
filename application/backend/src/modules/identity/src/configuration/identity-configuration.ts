import { AppConfigurationError, AppEnvironment } from '@pleey/backend-configuration';
import type { TokenConfig } from '../domain/ports/auth-token.service.js';
import type { CaptchaConfig } from '../infrastructure/captcha/captcha-config.token.js';
import type { PasswordRecoveryConfig } from '../infrastructure/services/password-recovery-config.token.js';

export class IdentityConfiguration {
  constructor(private readonly environment: AppEnvironment) {}

  read() {
    const jwtSecret = this.environment.getRequiredString('JWT_SECRET');
    const accessToken: TokenConfig = {
      secret: jwtSecret,
      expiresInSeconds: this.environment.getPositiveInteger('JWT_ACCESS_EXPIRES_IN_SECONDS'),
    };
    const refreshToken: TokenConfig = {
      secret: this.environment.getRequiredString('JWT_REFRESH_SECRET'),
      expiresInSeconds: this.environment.getPositiveInteger('JWT_REFRESH_EXPIRES_IN_SECONDS'),
    };
    return {
      jwtSecret,
      accessToken,
      refreshToken,
      passwordRecovery: this.createPasswordRecoveryConfig(),
      captcha: this.createCaptchaConfig(),
      authPublicApiBaseUrl: this.environment.getOptionalString('API_BASE_URL'),
    };
  }

  private createCaptchaConfig(): CaptchaConfig {
    const secret = this.environment.getRequiredString('CAP_SECRET');
    if (Buffer.byteLength(secret, 'utf8') < 32)
      throw new AppConfigurationError('CAP_SECRET must contain at least 32 bytes');
    const valkeyUrl = this.environment.getRequiredString('VALKEY_URL');
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(valkeyUrl);
    } catch {
      // Do not include credential-bearing URL contents in startup errors.
      throw new AppConfigurationError('VALKEY_URL must be a valid redis:// or rediss:// URL');
    }
    if (!['redis:', 'rediss:'].includes(parsedUrl.protocol) || !parsedUrl.hostname)
      throw new AppConfigurationError('VALKEY_URL must use redis:// or rediss:// with a hostname');
    return { secret, valkeyUrl };
  }

  private createPasswordRecoveryConfig(): PasswordRecoveryConfig {
    const frontendUrl = this.environment.getRequiredString('FRONTEND_URL');
    const requireHttps = this.environment.getBoolean('FRONTEND_REQUIRE_HTTPS');
    let url: URL;
    try {
      url = new URL(frontendUrl);
    } catch {
      throw new AppConfigurationError('FRONTEND_URL must be a valid HTTP(S) URL');
    }
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      (requireHttps && url.protocol !== 'https:') ||
      url.username ||
      url.password
    ) {
      throw new AppConfigurationError(
        'FRONTEND_URL must be an HTTP(S) URL without credentials and use HTTPS when FRONTEND_REQUIRE_HTTPS is true',
      );
    }
    const smtpUser = this.environment.getOptionalString('SMTP_USER');
    const smtpPassword = this.environment.getOptionalString('SMTP_PASSWORD');
    if (Boolean(smtpUser) !== Boolean(smtpPassword))
      throw new AppConfigurationError('SMTP_USER and SMTP_PASSWORD must be configured together');
    return {
      frontendUrl: url.origin,
      smtpHost: this.environment.getRequiredString('SMTP_HOST'),
      smtpPort: this.environment.getPort('SMTP_PORT'),
      smtpSecure: this.environment.getBoolean('SMTP_SECURE'),
      smtpRequireTls: this.environment.getBoolean('SMTP_REQUIRE_TLS'),
      smtpUser,
      smtpPassword,
      resetTokenLifetimeMinutes: this.environment.getPositiveInteger('PASSWORD_RESET_TOKEN_LIFETIME_MINUTES'),
      from: this.environment.getRequiredString('SMTP_FROM'),
    };
  }
}
