import {
  IdentityTransferChoice,
  IdentityTransferConflictKind,
  IdentityTransferEffectKind,
  IdentityTransferState,
} from '@pleey/domain/identity';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PartyJourneyFixtureFactory } from '../../../../../test-utils/fixtures/party-journey-fixture-factory';
import { AuthContextMockFactory } from '../../../../../test-utils/mocks/auth-context-mock-factory';
import { renderWithUiProvider } from '../../../../../test-utils/render-with-ui-provider';
import { IdentityLinkingStatus } from './identity-linking-status';

vi.mock('../../../../shared/i18n/use-presentation-translation', async () => {
  const { PresentationTranslationMockFactory } = await import(
    'src/test-utils/mocks/presentation-translation-mock-factory'
  );
  return new PresentationTranslationMockFactory().createModule();
});

describe('IdentityLinkingStatus', () => {
  it('requires consent for the identified other party and retains committed effects after cancellation', async () => {
    // Arrange + Act + Assert
    const auth = new AuthContextMockFactory().createValue({
      hasLinkIntent: true,
      linking: {
        id: 'link-1',
        generation: 1,
        state: IdentityTransferState.NEEDS_DECISION,
        expiresAt: '2026-12-04T00:00:00Z',
        conflict: { kind: IdentityTransferConflictKind.OTHER_ACTIVE_PARTY, partyId: 'other-party' },
        committedEffects: [{ kind: IdentityTransferEffectKind.TRANSFERRED, partyId: 'finished-party' }],
        partialEffects: true,
      },
    });
    const fixture = new PartyJourneyFixtureFactory().create({ auth });
    const Wrapper = fixture.wrapper;
    const { rerender } = renderWithUiProvider(
      <Wrapper>
        <IdentityLinkingStatus />
      </Wrapper>,
    );
    expect(screen.getByRole('button', { name: 'auth.linking.continue' })).toBeDisabled();
    expect(screen.getByText('auth.linking.effects.TRANSFERRED (partyId=finished-party)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'auth.linking.confirmLeave (partyId=other-party)' }));
    fireEvent.click(screen.getByRole('button', { name: 'auth.linking.continue' }));
    await waitFor(() => expect(auth.decideLink).toHaveBeenCalledWith(IdentityTransferChoice.LEAVE_OTHER_PARTY));
    // A changed target/generation must get fresh consent.
    Object.assign(auth, {
      linking: {
        ...auth.linking,
        generation: 2,
        conflict: { kind: IdentityTransferConflictKind.OTHER_ACTIVE_PARTY, partyId: 'replacement-party' },
      },
    });
    rerender(
      <Wrapper>
        <IdentityLinkingStatus />
      </Wrapper>,
    );
    expect(screen.getByRole('button', { name: 'auth.linking.continue' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'auth.linking.cancel' }));
    await waitFor(() => expect(auth.decideLink).toHaveBeenCalledWith(IdentityTransferChoice.CANCEL));
    Object.assign(auth, {
      linking: { ...auth.linking, state: IdentityTransferState.CANCELLED_PARTIAL, conflict: null },
    });
    rerender(
      <Wrapper>
        <IdentityLinkingStatus />
      </Wrapper>,
    );
    expect(screen.getByText('auth.linking.states.CANCELLED_PARTIAL')).toBeInTheDocument();
    expect(screen.getByText('auth.linking.effects.TRANSFERRED (partyId=finished-party)')).toBeInTheDocument();
    expect(auth.signOut).not.toHaveBeenCalled();
  });
});
