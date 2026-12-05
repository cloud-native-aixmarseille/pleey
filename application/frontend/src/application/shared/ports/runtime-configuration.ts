import type { CapabilityValues } from '@pleey/domain/capabilities';
import type { ApplicationShellConfig } from './application-shell-config.port';

export const CAPABILITY_VALUES = Symbol('CapabilityValues');
export interface ApplicationRuntimeConfiguration extends ApplicationShellConfig {
  readonly capabilities: CapabilityValues;
}
