import {
  applyMockFactoryConfig,
  type MockFactoryConfig,
  type MockFactoryMethodKinds,
  mockFn,
} from '@pleey/backend-primitives/testing';
import type { Mocked } from 'vitest';
import type { PartyPlayerSessionRegistry } from '../../domain/player/services/party-player-session-registry.js';

type PartyPlayerSessionRegistryMockShape = Pick<
  PartyPlayerSessionRegistry,
  'registerSession' | 'hasActiveSession' | 'isCurrentSession' | 'invalidateSession' | 'invalidateAllSessions'
>;

const PARTY_PLAYER_SESSION_REGISTRY_METHOD_KINDS: MockFactoryMethodKinds<PartyPlayerSessionRegistryMockShape> = {
  resolved: [],
  returned: ['registerSession', 'hasActiveSession', 'isCurrentSession', 'invalidateSession', 'invalidateAllSessions'],
};

export const createPartyPlayerSessionRegistryMock = (
  config: MockFactoryConfig<PartyPlayerSessionRegistryMockShape> = {},
): Mocked<PartyPlayerSessionRegistryMockShape> => {
  const mock: Mocked<PartyPlayerSessionRegistryMockShape> = {
    registerSession: mockFn<PartyPlayerSessionRegistry['registerSession']>().mockImplementation(
      (_partyId, _playerIdentity, sessionId) => ({
        sessionId,
        previousSessionId: null,
      }),
    ),
    hasActiveSession: mockFn<PartyPlayerSessionRegistry['hasActiveSession']>().mockReturnValue(false),
    isCurrentSession: mockFn<PartyPlayerSessionRegistry['isCurrentSession']>().mockReturnValue(false),
    invalidateSession: mockFn<PartyPlayerSessionRegistry['invalidateSession']>().mockReturnValue(false),
    invalidateAllSessions: mockFn<PartyPlayerSessionRegistry['invalidateAllSessions']>(),
  };

  applyMockFactoryConfig(mock, config, PARTY_PLAYER_SESSION_REGISTRY_METHOD_KINDS);
  return mock;
};
