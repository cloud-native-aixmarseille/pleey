import { Capability, type CapabilityValues } from '@pleey/domain/capabilities';
import { StartupCapabilities } from '../../contracts/startup-capabilities.js';

export function createStartupCapabilitiesFixture(overrides: Partial<CapabilityValues> = {}): StartupCapabilities {
  return new StartupCapabilities({
    [Capability.EMAIL]: false,
    [Capability.MEDIA]: false,
    [Capability.IMPORTS]: false,
    [Capability.CAPTCHA]: false,
    [Capability.DISTRIBUTED_PARTIES]: false,
    ...overrides,
  });
}
