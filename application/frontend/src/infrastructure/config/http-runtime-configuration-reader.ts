import { isCapabilityValues } from '@pleey/domain/capabilities';
import type { ApplicationRuntimeConfiguration } from '../../application/shared/ports/runtime-configuration';
import { ClientUpdateRequiredError } from '../../domains/shared/errors/client-update-required-error';
import { RuntimeConfigurationUnavailableError } from '../../domains/shared/errors/runtime-configuration-unavailable-error';

export class HttpRuntimeConfigurationReader {
  async load(): Promise<ApplicationRuntimeConfiguration> {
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
      payload &&
      typeof payload === 'object' &&
      'contractVersion' in payload &&
      typeof payload.contractVersion === 'number' &&
      Number.isSafeInteger(payload.contractVersion) &&
      payload.contractVersion > 0 &&
      payload.contractVersion !== 1
    ) {
      throw new ClientUpdateRequiredError({ operation: 'loadRuntimeConfiguration' });
    }
    if (
      !payload ||
      typeof payload !== 'object' ||
      !('contractVersion' in payload) ||
      payload.contractVersion !== 1 ||
      !('appVersion' in payload) ||
      typeof payload.appVersion !== 'string' ||
      !payload.appVersion.trim() ||
      !('feedbackUrl' in payload) ||
      typeof payload.feedbackUrl !== 'string' ||
      !('capabilities' in payload) ||
      !isCapabilityValues(payload.capabilities)
    ) {
      throw new RuntimeConfigurationUnavailableError({ reason: 'invalid-payload' });
    }
    if (payload.feedbackUrl) {
      const url = new URL(payload.feedbackUrl);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
        throw new RuntimeConfigurationUnavailableError({ reason: 'unsafe-feedback-url' });
      }
    }
    return Object.freeze({
      appVersion: payload.appVersion,
      feedbackUrl: payload.feedbackUrl,
      capabilities: Object.freeze({ ...payload.capabilities }),
    });
  }
}
