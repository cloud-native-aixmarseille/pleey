import { inject, injectable } from 'inversify';
import { createElement, type PropsWithChildren, type ReactNode } from 'react';
import { type MediaAccessPort, MediaAccessPortToken } from '../../../../domains/media/ports/media-access.port';
import { useParty } from '../../../../presentation/game/party/shared/contexts/party-context';
import { provideMediaAccess } from '../../../../presentation/shared/media/media-access-context';
import { AppProviderOrder, BaseAppProviderFactory } from '../../app-provider-factory';

function AppMediaProvider({ children, access }: PropsWithChildren<{ readonly access: MediaAccessPort }>) {
  const party = useParty();
  return provideMediaAccess(children, {
    renew: (request) => (request.partyId === undefined ? access.renew(request) : party.renewMedia(request)),
  });
}

@injectable()
export class AppMediaProviderFactory extends BaseAppProviderFactory {
  readonly order = AppProviderOrder.MEDIA;
  constructor(@inject(MediaAccessPortToken) private readonly access: MediaAccessPort) {
    super();
  }
  protected create(children: ReactNode): ReactNode {
    return createElement(AppMediaProvider, { access: this.access }, children);
  }
}
