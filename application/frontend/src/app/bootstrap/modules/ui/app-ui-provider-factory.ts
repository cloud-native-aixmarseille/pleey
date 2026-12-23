import { Capability, type CapabilityValues } from '@pleey/domain/capabilities';
import { inject, injectable } from 'inversify';
import { createElement, type PropsWithChildren, type ReactNode } from 'react';
import { CAPABILITY_VALUES } from '../../../../application/shared/ports/runtime-configuration';
import type { UiPort } from '../../../../application/shared/ports/ui.port';
import { MantineUiAdapter } from '../../../../infrastructure/ui/mantine-ui.adapter';
import { PresentationUiProvider, PresentationUiRoot } from '../../../../presentation/shared/ui/provider';
import { AppProviderOrder, BaseAppProviderFactory } from '../../app-provider-factory';

function AppUiProvider({ children, uiPort }: PropsWithChildren<{ readonly uiPort: UiPort }>) {
  return createElement(
    PresentationUiProvider,
    { value: uiPort },
    createElement(PresentationUiRoot, undefined, children),
  );
}

@injectable()
export class AppUiProviderFactory extends BaseAppProviderFactory {
  readonly order = AppProviderOrder.UI;
  private readonly uiPort: UiPort;
  constructor(@inject(CAPABILITY_VALUES) capabilities: Pick<CapabilityValues, Capability.MEDIA>) {
    super();
    this.uiPort = new MantineUiAdapter({ mediaEnabled: capabilities[Capability.MEDIA] }).createPort();
  }

  protected create(children: ReactNode): ReactNode {
    return createElement(AppUiProvider, { uiPort: this.uiPort }, children);
  }
}
