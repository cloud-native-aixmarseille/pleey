import { ContainerModule } from 'inversify';
import { type MediaAccessPort, MediaAccessPortToken } from '../../../../domains/media/ports/media-access.port';
import { GraphqlQuestionMediaAccessAdapter } from '../../../../infrastructure/game/types/quiz/graphql-question-media-access.adapter';
import { AppProviderFactoryToken } from '../../app-provider-factory';
import { AppMediaProviderFactory } from './app-media-provider-factory';

export const mediaContainerModule = new ContainerModule(({ bind }) => {
  bind(GraphqlQuestionMediaAccessAdapter).toSelf().inSingletonScope();
  bind<MediaAccessPort>(MediaAccessPortToken).toService(GraphqlQuestionMediaAccessAdapter);
  bind(AppMediaProviderFactory).toSelf().inSingletonScope();
  bind(AppProviderFactoryToken).toService(AppMediaProviderFactory);
});
