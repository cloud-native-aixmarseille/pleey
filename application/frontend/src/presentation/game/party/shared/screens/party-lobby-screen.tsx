import { useEffect } from 'react';
import {
  PresentationRedirect,
  usePresentationNavigate,
  usePresentationPathname,
} from '../../../../shared/routing/router';
import { ThemeBrandSurface } from '../../../../theme/components/theme-brand-surface';
import { PartyScreenContent } from './components/party-screen-content';
import type { PartyLobbyScreenProps } from './party-lobby-screen-props';
import { PartyLobbyRouteKind, resolvePartyScreenSectionFromPathname } from './party-lobby-screen-route-utils';
import { resolveDefaultPartyAbsoluteUrl } from './party-lobby-screen-route-utils.js';
import { usePartyLobbyScreenState } from './use-party-lobby-screen-state';
import { usePartyTheme } from './use-party-theme';

export function PartyLobbyScreen(props: PartyLobbyScreenProps) {
  const requestedRouteKind = props.routeKind ?? PartyLobbyRouteKind.PIN;
  const navigate = usePresentationNavigate();
  const pathname = usePresentationPathname();
  const screenSection = props.screenSection ?? resolvePartyScreenSectionFromPathname(pathname, requestedRouteKind);
  const resolvePartyAbsoluteUrl = props.resolvePartyAbsoluteUrl ?? resolveDefaultPartyAbsoluteUrl;
  const state = usePartyLobbyScreenState({
    ...props,
    routeKind: requestedRouteKind,
    screenSection,
  });
  usePartyTheme(state.party?.themeDocument);
  const shouldAnimateJourneyRedirect =
    state.routeKind === PartyLobbyRouteKind.PARTY_ID &&
    state.normalizedPartyId !== null &&
    state.redirectTo !== null &&
    state.redirectTo !== pathname &&
    state.redirectTo.startsWith(`/party/${state.normalizedPartyId}/`);

  useEffect(() => {
    if (!shouldAnimateJourneyRedirect || state.redirectTo === null) {
      return;
    }

    navigate(state.redirectTo);
  }, [navigate, shouldAnimateJourneyRedirect, state.redirectTo]);

  if (state.redirectTo && !shouldAnimateJourneyRedirect) {
    return <PresentationRedirect to={state.redirectTo} />;
  }

  return (
    <ThemeBrandSurface>
      <PartyScreenContent
        resolvePartyAbsoluteUrl={resolvePartyAbsoluteUrl}
        screenSection={screenSection}
        state={state}
      />
    </ThemeBrandSurface>
  );
}
