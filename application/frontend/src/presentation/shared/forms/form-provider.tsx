import { createContext, type PropsWithChildren, useContext } from 'react';
import type { FormPort } from '../../../application/shared/ports/form.port';
import { PresentationFormProviderRequiredError } from '../../../domains/shared/errors/presentation-form-provider-required-error.js';

const FormContext = createContext<FormPort | null>(null);

interface PresentationFormProviderProps extends PropsWithChildren {
  readonly value: FormPort;
}

export function PresentationFormProvider({ children, value }: PresentationFormProviderProps) {
  return <FormContext.Provider value={value}>{children}</FormContext.Provider>;
}

export function usePresentationFormPort(): FormPort {
  const port = useContext(FormContext);

  if (!port) {
    throw new PresentationFormProviderRequiredError({
      consumer: 'usePresentationFormPort',
      contextName: 'FormContext',
    });
  }

  return port;
}
