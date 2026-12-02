import { Container, type ContainerModule } from 'inversify';
import {
  APPLICATION_SHELL_CONFIG_PORT,
  type ApplicationShellConfig,
  type ApplicationShellConfigPort,
} from '../../application/shared/ports/application-shell-config.port';
import { ApplicationShellConfigAdapter } from '../../infrastructure/config/application-shell-config.adapter';
import { formContainerModule } from './modules/form/container';
import { guideContainerModule } from './modules/guide/container';
import { identityContainerModule } from './modules/identity/container';
import { keyboardContainerModule } from './modules/keyboard/container';
import { mediaContainerModule } from './modules/media/container';
import { partyContainerModule } from './modules/party/container';
import { patienceContainerModule } from './modules/patience/container';
import { routingContainerModule } from './modules/routing/container';
import { translationContainerModule } from './modules/translation/container';
import { uiContainerModule } from './modules/ui/container';
import { workspaceContainerModule } from './modules/workspace/container';

const bootstrapContainerModules = [
  guideContainerModule,
  uiContainerModule,
  translationContainerModule,
  routingContainerModule,
  formContainerModule,
  keyboardContainerModule,
  identityContainerModule,
  patienceContainerModule,
  workspaceContainerModule,
  partyContainerModule,
  mediaContainerModule,
] as const satisfies readonly ContainerModule[];

export function createAppContainer(configuration: ApplicationShellConfig): Container {
  const container = new Container({ defaultScope: 'Singleton' });
  container
    .bind<ApplicationShellConfigPort>(APPLICATION_SHELL_CONFIG_PORT)
    .toConstantValue(new ApplicationShellConfigAdapter(configuration));
  container.load(...bootstrapContainerModules);
  return container;
}
