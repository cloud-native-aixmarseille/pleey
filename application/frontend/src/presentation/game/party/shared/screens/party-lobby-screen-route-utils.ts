import type { PartyId, PartyPin, PartyStageId } from '@pleey/domain/party';

export enum PartyLobbyRouteKind {
  PARTY_ID = 'partyId',
  PIN = 'pin',
}

export enum PartyScreenSection {
  LEADERBOARD = 'leaderboard',
  LOBBY = 'lobby',
  RESULT = 'result',
  STAGE = 'stage',
}

export function resolveDefaultPartyAbsoluteUrl(pin: PartyPin): string {
  return `${window.location.origin}/join/${pin}`;
}

export function defaultResolveHostedPartyRoute(partyId: PartyId): string {
  return `/party/${partyId}/lobby`;
}

export function defaultResolvePartyLeaderboardRoute(partyId: PartyId): string {
  return `/party/${partyId}/final`;
}

export function defaultResolvePartyResultRoute(partyId: PartyId, stageId: PartyStageId): string {
  return `/party/${partyId}/stage/${stageId}/result`;
}

export function defaultResolvePartyStageRoute(partyId: PartyId, stageId: PartyStageId): string {
  return `/party/${partyId}/stage/${stageId}`;
}

export function defaultResolveHomeRoute(): string {
  return '/';
}

export function defaultResolveDashboardRoute(): string {
  return '/workspace/dashboard';
}

export function resolveStageSegmentFromPathname(pathname: string, routeKind: PartyLobbyRouteKind): string | undefined {
  if (routeKind !== PartyLobbyRouteKind.PARTY_ID) {
    return undefined;
  }

  const match = /^\/party\/[^/]+\/stage\/([^/]+)(?:\/result)?$/.exec(pathname);

  return match?.[1];
}

export function resolvePartyScreenSectionFromPathname(
  pathname: string,
  routeKind: PartyLobbyRouteKind,
): PartyScreenSection {
  if (routeKind === PartyLobbyRouteKind.PIN) {
    return PartyScreenSection.LOBBY;
  }

  if (pathname.endsWith('/final')) {
    return PartyScreenSection.LEADERBOARD;
  }

  if (pathname.endsWith('/result')) {
    return PartyScreenSection.RESULT;
  }

  if (/\/stage\/[^/]+$/.test(pathname)) {
    return PartyScreenSection.STAGE;
  }

  return PartyScreenSection.LOBBY;
}
