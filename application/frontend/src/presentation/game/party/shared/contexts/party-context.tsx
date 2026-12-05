import { createContext, type PropsWithChildren, useContext } from 'react';
import type { PartyJourney } from '../../../../../application/game/party/shared/ports/party-journey';
import { PartyProviderRequiredError } from '../../../../../domains/shared/errors/party-provider-required-error';

const PartyContext = createContext<PartyJourney | null>(null);
export function PartyProvider({ children, value }: PropsWithChildren<{ readonly value: PartyJourney }>) {
  return <PartyContext value={value}>{children}</PartyContext>;
}
export function useParty(): PartyJourney {
  const value = useContext(PartyContext);
  if (!value) throw new PartyProviderRequiredError({ consumer: 'useParty', contextName: 'PartyContext' });
  return value;
}
