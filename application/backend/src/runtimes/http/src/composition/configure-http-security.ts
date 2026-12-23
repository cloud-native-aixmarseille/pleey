import type { INestApplication } from '@nestjs/common';

export function configureHttpSecurity(application: INestApplication, trustedOrigins: readonly string[]): void {
  application.useSecurityHeaders();
  application.enableCsrfProtection({ trustedOrigins: [...trustedOrigins] });
}
