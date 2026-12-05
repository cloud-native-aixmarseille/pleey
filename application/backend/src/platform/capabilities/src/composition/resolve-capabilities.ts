import { EnvVarProvider } from '@openfeature/env-var-provider';
import { ErrorCode, OpenFeature } from '@openfeature/server-sdk';
import { AppConfigurationError, AppEnvironment } from '@pleey/backend-configuration';
import { CAPABILITY_KEYS, type CapabilityValues } from '@pleey/domain/capabilities';
import { CapabilityConfiguration } from '../configuration/capability-configuration.js';
import { StartupCapabilities } from '../contracts/startup-capabilities.js';

const domain = 'pleey-startup-capabilities';

export async function resolveCapabilities(environment: AppEnvironment): Promise<StartupCapabilities> {
  const configuration = new CapabilityConfiguration(environment);
  const requested = configuration.read();
  try {
    await OpenFeature.setProviderAndWait(domain, new EnvVarProvider());
  } catch {
    throw new AppConfigurationError('Capability provider could not initialize');
  }
  const client = OpenFeature.getClient(domain);
  // Provider parse errors can contain the raw setting. Surface only validated names and static diagnostics.
  client.setLogger({ error: () => {}, warn: () => {}, info: () => {}, debug: () => {} });
  const effective = {} as Record<(typeof CAPABILITY_KEYS)[number], boolean>;
  for (const key of CAPABILITY_KEYS) {
    const result = await client.getBooleanDetails(configuration.flagName(key), false);
    const missing = requested[key] === undefined && result.errorCode === ErrorCode.FLAG_NOT_FOUND;
    if ((result.errorCode && !missing) || result.value !== (requested[key] ?? false)) {
      throw new AppConfigurationError(`Capability '${key}' could not be evaluated from the validated startup settings`);
    }
    effective[key] = result.value;
  }
  return new StartupCapabilities(effective satisfies CapabilityValues);
}

/** The process composition root owns the only OpenFeature integration. */
export async function closeCapabilityProvider(): Promise<void> {
  await OpenFeature.close();
}
