import i18n from 'i18next';
import { createRoot, type Root } from 'react-dom/client';
import { ClientUpdateRequiredError } from '../../domains/shared/errors/client-update-required-error';
import { RootElementNotFoundError } from '../../domains/shared/errors/root-element-not-found-error.js';
import { HttpRuntimeConfigurationReader } from '../../infrastructure/config/http-runtime-configuration-reader';
import { Button } from '../../presentation/shared/ui/actions/button';
import { AppRouter } from '../routing/app-router';
import { createAppContainer } from './create-app-container';
import { createAppRouter } from './modules/routing/container';
import { AppUiProviderFactory } from './modules/ui/app-ui-provider-factory';

export class AppRenderer {
  private readonly root: Root;
  private readonly configurationReader = new HttpRuntimeConfigurationReader();
  private readonly uiProvider = new AppUiProviderFactory({ media: false });

  constructor() {
    const element = document.getElementById('root');

    if (!element) {
      throw new RootElementNotFoundError({ elementId: 'root' });
    }

    this.root = createRoot(element);
  }

  async render(): Promise<void> {
    this.root.render(this.uiProvider.wrap(<main role="status">{i18n.t('shared.bootstrap.loading')}</main>));
    let configuration: Awaited<ReturnType<HttpRuntimeConfigurationReader['load']>>;
    try {
      configuration = await this.configurationReader.load();
    } catch (error) {
      const updateRequired = error instanceof ClientUpdateRequiredError;
      this.root.render(
        this.uiProvider.wrap(
          <main>
            <p role="alert">
              {i18n.t(updateRequired ? 'shared.bootstrap.updateRequired' : 'shared.bootstrap.unavailable')}
            </p>
            <Button onClick={() => (updateRequired ? window.location.reload() : void this.render())}>
              {i18n.t(updateRequired ? 'shared.bootstrap.reload' : 'shared.bootstrap.retry')}
            </Button>
          </main>,
        ),
      );
      return;
    }

    const container = createAppContainer(configuration);
    const router = createAppRouter(container);

    this.root.render(<AppRouter router={router} />);
  }
}
