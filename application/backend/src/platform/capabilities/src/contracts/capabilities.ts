import type { Capability, CapabilityValues } from '@pleey/domain/capabilities';

export const CapabilitiesProvider = Symbol('Capabilities');
export interface Capabilities {
  readonly values: CapabilityValues;
  isEnabled(capability: Capability): boolean;
  require(capability: Capability): void;
}
