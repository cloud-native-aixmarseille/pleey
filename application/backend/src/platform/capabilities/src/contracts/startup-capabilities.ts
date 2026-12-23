import { DomainError } from '@pleey/backend-primitives/errors';
import { type Capability, CapabilityErrorCode, type CapabilityValues } from '@pleey/domain/capabilities';
import type { Capabilities } from './capabilities.js';

export class StartupCapabilities implements Capabilities {
  readonly values: CapabilityValues;
  constructor(values: CapabilityValues) {
    this.values = Object.freeze({ ...values });
  }
  isEnabled(capability: Capability): boolean {
    return this.values[capability];
  }
  require(capability: Capability): void {
    if (!this.isEnabled(capability))
      throw new DomainError(
        { code: CapabilityErrorCode.DISABLED, messageKey: 'shared.errors.capabilityDisabled' },
        { capability },
      );
  }
}
