import { AppConfigurationError, type AppEnvironment } from '@pleey/backend-configuration';
import { MediaConfiguration } from '@pleey/backend-media/configuration';
import { Capability, type CapabilityValues } from '@pleey/domain/capabilities';
import type { WorkerRuntimeConfiguration } from './composition/worker-runtime-module.js';
import type { WorkerMailConfiguration } from './worker-mail-configuration.js';

export function loadWorkerConfiguration(
  environment: AppEnvironment,
  capabilities: CapabilityValues,
): WorkerRuntimeConfiguration {
  return {
    email: capabilities[Capability.EMAIL] ? readMailConfiguration(environment) : null,
    mailConcurrency:
      capabilities[Capability.EMAIL] && environment.has('MAIL_CONCURRENCY')
        ? environment.getBoundedInteger('MAIL_CONCURRENCY', 1, 16)
        : 2,
    mediaStorage: capabilities[Capability.MEDIA] ? new MediaConfiguration(environment).readStorage() : null,
  };
}

function readMailConfiguration(environment: AppEnvironment): WorkerMailConfiguration {
  let frontend: URL;
  try {
    frontend = new URL(environment.getRequiredString('FRONTEND_URL'));
  } catch {
    throw new AppConfigurationError('FRONTEND_URL must be an HTTP(S) origin');
  }
  if (
    !['http:', 'https:'].includes(frontend.protocol) ||
    frontend.username ||
    frontend.password ||
    frontend.pathname !== '/' ||
    frontend.search ||
    frontend.hash ||
    (environment.getBooleanOrDefault('FRONTEND_REQUIRE_HTTPS', true) && frontend.protocol !== 'https:')
  )
    throw new AppConfigurationError('FRONTEND_URL must be an allowed HTTP(S) origin');
  const from = environment.getRequiredString('SMTP_FROM');
  const host = environment.getRequiredString('SMTP_HOST');
  if (/[\r\n]/.test(from) || /[\s/@]/.test(host))
    throw new AppConfigurationError('SMTP_FROM and SMTP_HOST must be valid single-line settings');
  const user = environment.getOptionalString('SMTP_USER');
  const password = environment.getOptionalString('SMTP_PASSWORD');
  if (Boolean(user) !== Boolean(password))
    throw new AppConfigurationError('SMTP_USER and SMTP_PASSWORD must be configured together');
  return {
    frontendUrl: frontend.origin,
    from,
    smtp: {
      host,
      port: environment.has('SMTP_PORT') ? environment.getPort('SMTP_PORT') : 587,
      secure: environment.getBooleanOrDefault('SMTP_SECURE', false),
      requireTls: environment.getBooleanOrDefault('SMTP_REQUIRE_TLS', true),
      user,
      password,
    },
  };
}
