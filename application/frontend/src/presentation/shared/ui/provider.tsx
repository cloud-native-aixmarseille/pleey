import { type PropsWithChildren, useContext } from 'react';
import type { PresentationUiThemeState, ThemePreviewProps, UiPort } from '../../../application/shared/ports/ui.port';
import { PresentationUiProviderRequiredError } from '../../../domains/shared/errors/presentation-ui-provider-required-error.js';
import { PresentationToastProvider, PresentationToastViewport } from './feedback/presentation-toast';
import { UiContext } from './ui-context';

interface PresentationUiProviderProps extends PropsWithChildren {
  readonly value: UiPort;
}

export function PresentationUiProvider({ children, value }: PresentationUiProviderProps) {
  return <UiContext.Provider value={value}>{children}</UiContext.Provider>;
}

function usePresentationUiPort(): UiPort {
  const port = useContext(UiContext);

  if (!port) {
    throw new PresentationUiProviderRequiredError({
      consumer: 'usePresentationUiPort',
      contextName: 'UiContext',
    });
  }

  return port;
}

export function usePresentationThemeState(): PresentationUiThemeState {
  return usePresentationUiPort().useThemeState();
}

export function PresentationUiRoot({ children }: PropsWithChildren) {
  const { Provider } = usePresentationUiPort();

  return (
    <Provider>
      <PresentationToastProvider>
        {children}
        <PresentationToastViewport />
      </PresentationToastProvider>
    </Provider>
  );
}

export function PresentationThemePreview(props: ThemePreviewProps) {
  const { ThemePreview } = usePresentationUiPort();
  return <ThemePreview {...props} />;
}
