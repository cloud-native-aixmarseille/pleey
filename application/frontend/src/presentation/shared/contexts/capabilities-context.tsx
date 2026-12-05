import type { CapabilityValues } from '@pleey/domain/capabilities';
import { createContext, type PropsWithChildren, useContext } from 'react';
import { PresentationRuntimeDependencyProviderRequiredError } from '../../../domains/shared/errors/presentation-runtime-dependency-provider-required-error';

const CapabilitiesContext = createContext<CapabilityValues | null>(null);

export function CapabilitiesProvider({ value, children }: PropsWithChildren<{ readonly value: CapabilityValues }>) {
  return <CapabilitiesContext.Provider value={value}>{children}</CapabilitiesContext.Provider>;
}

export function useCapabilities(): CapabilityValues {
  const capabilities = useContext(CapabilitiesContext);
  if (!capabilities)
    throw new PresentationRuntimeDependencyProviderRequiredError({
      consumer: 'useCapabilities',
      contextName: 'CapabilitiesContext',
    });
  return capabilities;
}
