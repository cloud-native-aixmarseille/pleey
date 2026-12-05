import { AppConfigurationError, AppEnvironment } from '@pleey/backend-configuration';
import { CAPABILITY_KEYS, Capability } from '@pleey/domain/capabilities';

export class CapabilityConfiguration {
  constructor(private readonly environment: AppEnvironment) {}

  read(): Readonly<Partial<Record<Capability, boolean>>> {
    const known = new Map(CAPABILITY_KEYS.map((key) => [this.environmentName(key), key]));
    const result: Partial<Record<Capability, boolean>> = {};
    for (const [name, raw] of Object.entries(this.environment.getNamespace('PLEEY_CAPABILITY_'))) {
      const key = known.get(name);
      if (!key) throw new AppConfigurationError(`Unknown capability setting: ${name}`);
      if (raw === undefined) continue;
      if (raw !== 'true' && raw !== 'false') throw new AppConfigurationError(`${name} must be 'true' or 'false'`);
      result[key] = raw === 'true';
    }
    if (result[Capability.DISTRIBUTED_PARTIES])
      throw new AppConfigurationError('Distributed parties are not supported by this release');
    return Object.freeze(result);
  }

  flagName(capability: Capability): string {
    return `pleey-capability-${capability}`;
  }
  private environmentName(capability: Capability): string {
    return `PLEEY_CAPABILITY_${capability.replaceAll('-', '_').toUpperCase()}`;
  }
}
