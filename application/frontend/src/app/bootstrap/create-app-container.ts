import { Container, type ContainerModule } from 'inversify';
import {
  APPLICATION_SHELL_CONFIG_PORT,
  type ApplicationShellConfigPort,
} from '../../application/shared/ports/application-shell-config.port';
import { type InstallationPort, InstallationPortToken } from '../../application/shared/ports/installation.port';
import {
  type ApplicationRuntimeConfiguration,
  CAPABILITY_VALUES,
} from '../../application/shared/ports/runtime-configuration';
import { ApplicationShellConfigAdapter } from '../../infrastructure/config/application-shell-config.adapter';
import { AppProviderFactoryToken } from './app-provider-factory';
import { CapabilitiesProviderFactory } from './capabilities-provider-factory';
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

export function createAppContainer(
  configuration: ApplicationRuntimeConfiguration,
  installation: InstallationPort,
): Container {
  const container = new Container({ defaultScope: 'Singleton' });
  container.bind(InstallationPortToken).toConstantValue(installation);
  container
    .bind<ApplicationShellConfigPort>(APPLICATION_SHELL_CONFIG_PORT)
    .toConstantValue(new ApplicationShellConfigAdapter(configuration));
  container.bind(CAPABILITY_VALUES).toConstantValue(configuration.capabilities);
  container.bind(CapabilitiesProviderFactory).toSelf().inSingletonScope();
  container.bind(AppProviderFactoryToken).toService(CapabilitiesProviderFactory);
  container.load(...bootstrapContainerModules);
  return container;
}
