import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PartyJourneyStatus } from '../../../../../application/game/party/shared/ports/party-journey';
import { HostPartyRuntimeCommand } from '../../../../../domains/game/party/host/ports/party-host-runtime-controls.port';
import { PartyManagementErrorCode } from '../../../../../domains/game/party/shared/errors/party-management-error-code';
import { PartyFixtureFactory } from '../../../../../test-utils/fixtures/party-fixture-factory';
import { PartyJourneyFixtureFactory } from '../../../../../test-utils/fixtures/party-journey-fixture-factory';
import { PartyLobbyRouteKind } from './party-lobby-screen-route-utils';
import { usePartyLobbyScreenState } from './use-party-lobby-screen-state';

vi.mock('../../../../shared/i18n/use-presentation-translation', async (importOriginal) => {
  const { PresentationTranslationMockFactory } = await import(
    'src/test-utils/mocks/presentation-translation-mock-factory'
  );
  return new PresentationTranslationMockFactory().createPartialModule(importOriginal);
});

describe('Party journey screen decisions', () => {
  it.each([
    { action: HostPartyRuntimeCommand.RestartStage, request: 'restartStage' as const },
    { action: HostPartyRuntimeCommand.RewindStage, request: 'rewindStage' as const },
    { action: HostPartyRuntimeCommand.RewindParty, request: 'rewindParty' as const },
  ])('requires explicit confirmation before $action', async ({ action, request }) => {
    // Arrange
    const fixture = new PartyJourneyFixtureFactory().create({
      journey: { party: new PartyFixtureFactory().createPartyObservation({ isObserverHost: true }) },
    });
    const { result } = renderHook(() => usePartyLobbyScreenState({ routeKind: PartyLobbyRouteKind.PARTY_ID }), {
      wrapper: fixture.wrapper,
    });
    // Act
    await act(() => result.current[request]());
    // Assert
    expect(result.current.pendingHostRuntimeConfirmationCommand).toBe(action);
    expect(fixture.journey.send).not.toHaveBeenCalled();
    // Act
    await act(() => result.current.confirmHostRuntimeConfirmation());
    // Assert
    expect(fixture.journey.send).toHaveBeenCalledTimes(1);
    expect(result.current.pendingHostRuntimeConfirmationCommand).toBeNull();
  });

  it('does not navigate away or rejoin when Leave has an unknown outcome', async () => {
    // Arrange
    const fixture = new PartyJourneyFixtureFactory().create({
      journey: { send: vi.fn().mockRejectedValue(new Error('Lost confirmation')) },
    });
    const { result, unmount } = renderHook(
      () => usePartyLobbyScreenState({ routeKind: PartyLobbyRouteKind.PARTY_ID }),
      { wrapper: fixture.wrapper },
    );
    // Act
    await act(() => result.current.leaveParty());
    unmount();
    // Assert
    expect(result.current.redirectTo).toBeNull();
    expect(fixture.journey.send).toHaveBeenCalledOnce();
    expect(fixture.journey.join).not.toHaveBeenCalled();
  });

  it.each([
    [PartyManagementErrorCode.PARTY_PASSWORD_REQUIRED, true],
    [PartyManagementErrorCode.PARTY_PASSWORD_INVALID, true],
    [PartyManagementErrorCode.VALIDATION_FAILED, false],
  ])(
    'waits for explicit join and handles %s as a password challenge only when appropriate',
    async (errorMessage, passwordRequired) => {
      // Arrange
      const fixture = new PartyJourneyFixtureFactory().create({
        pinRoute: true,
        journey: { party: null, status: PartyJourneyStatus.IDLE },
      });
      const { result, rerender } = renderHook(() => usePartyLobbyScreenState({}), { wrapper: fixture.wrapper });
      expect(fixture.journey.join).not.toHaveBeenCalled();
      // Act
      await act(() => result.current.joinParty());
      Object.assign(fixture.journey, { errorMessage });
      rerender();
      // Assert
      expect(fixture.journey.join).toHaveBeenCalledOnce();
      expect(result.current.joinPartyRequiresPassword).toBe(passwordRequired);
    },
  );
});
