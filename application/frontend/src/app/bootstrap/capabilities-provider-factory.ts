import type { CapabilityValues } from '@pleey/domain/capabilities';
import { inject, injectable } from 'inversify';
import { createElement, type ReactNode } from 'react';
import { CAPABILITY_VALUES } from '../../application/shared/ports/runtime-configuration';
import { CapabilitiesProvider } from '../../presentation/shared/contexts/capabilities-context';
import { AppProviderOrder, BaseAppProviderFactory } from './app-provider-factory';

@injectable()
export class CapabilitiesProviderFactory extends BaseAppProviderFactory {
  readonly order = AppProviderOrder.CAPABILITIES;
  constructor(@inject(CAPABILITY_VALUES) private readonly capabilities: CapabilityValues) {
    super();
  }
  protected create(children: ReactNode): ReactNode {
    return createElement(CapabilitiesProvider, { value: this.capabilities }, children);
  }
}
