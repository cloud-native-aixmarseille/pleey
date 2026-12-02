import type { ApplicationShellConfig } from '../../application/shared/ports/application-shell-config.port';
import { RuntimeConfigurationUnavailableError } from '../../domains/shared/errors/runtime-configuration-unavailable-error';

export class HttpRuntimeConfigurationReader {
  async load(): Promise<ApplicationShellConfig> {
    const response = await fetch('/api/runtime-config', {
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new RuntimeConfigurationUnavailableError({ status: response.status });
    const payload: unknown = await response.json();
    if (
      !payload ||
      typeof payload !== 'object' ||
      !('contractVersion' in payload) ||
      payload.contractVersion !== 1 ||
      !('appVersion' in payload) ||
      typeof payload.appVersion !== 'string' ||
      !payload.appVersion.trim() ||
      !('feedbackUrl' in payload) ||
      typeof payload.feedbackUrl !== 'string'
    ) {
      throw new RuntimeConfigurationUnavailableError({ reason: 'invalid-payload' });
    }
    if (payload.feedbackUrl) {
      const url = new URL(payload.feedbackUrl);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
        throw new RuntimeConfigurationUnavailableError({ reason: 'unsafe-feedback-url' });
      }
    }
    return Object.freeze({ appVersion: payload.appVersion, feedbackUrl: payload.feedbackUrl });
  }
}
