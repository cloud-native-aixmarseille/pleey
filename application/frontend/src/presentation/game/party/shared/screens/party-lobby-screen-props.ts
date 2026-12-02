import type { PartyId, PartyPin, PartyStageId } from '@pleey/domain/party';
import type { PartyLobbyRouteKind, PartyScreenSection } from './party-lobby-screen-route-utils';

export interface PartyLobbyScreenProps {
  readonly routeKind?: PartyLobbyRouteKind;
  readonly normalizePin?: (pin: string | undefined) => PartyPin | null;
  readonly normalizePartyId?: (partyId: string | undefined) => PartyId | null;
  readonly resolveDashboardRoute?: () => string;
  readonly resolveHomeRoute?: () => string;
  readonly resolvePartyAbsoluteUrl?: (pin: PartyPin) => string;
  readonly resolvePartyLobbyRoute?: (partyId: PartyId) => string;
  readonly resolvePartyLeaderboardRoute?: (partyId: PartyId) => string;
  readonly resolvePartyResultRoute?: (partyId: PartyId, stageId: PartyStageId) => string;
  readonly resolvePartyStageRoute?: (partyId: PartyId, stageId: PartyStageId) => string;
  readonly resolveJoinPartyRoute?: (pin: PartyPin) => string;
  readonly screenSection?: PartyScreenSection;
}
