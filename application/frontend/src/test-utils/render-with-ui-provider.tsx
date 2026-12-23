import { type RenderOptions, render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MantineUiAdapter } from '../infrastructure/ui/mantine-ui.adapter';
import { CaptchaProvider } from '../presentation/identity/contexts/captcha-context';
import { CapabilitiesProvider } from '../presentation/shared/contexts/capabilities-context';
import { PresentationUiProvider, PresentationUiRoot } from '../presentation/shared/ui/provider';
import { runtimeConfigurationFixture } from './fixtures/runtime-configuration-fixture';
import { CaptchaWidgetMockFactory } from './mocks/captcha-widget-mock-factory';

const captchaWidgetPort = new CaptchaWidgetMockFactory().create();
const uiPort = new MantineUiAdapter().createPort();

export function renderWithUiProvider(ui: ReactElement, options?: Omit<RenderOptions, 'wrapper'>) {
  return render(ui, {
    wrapper: ({ children }) => (
      <PresentationUiProvider value={uiPort}>
        <PresentationUiRoot>
          <CapabilitiesProvider value={runtimeConfigurationFixture.capabilities}>
            <CaptchaProvider value={captchaWidgetPort}>{children}</CaptchaProvider>
          </CapabilitiesProvider>
        </PresentationUiRoot>
      </PresentationUiProvider>
    ),
    ...options,
  });
}
