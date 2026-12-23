import { PartyStatus } from '@pleey/domain/party';
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PartyObservation } from '../../../../domains/game/party/shared/entities/party-observation';
import { PartyFixtureFactory } from '../../../../test-utils/fixtures/party-fixture-factory';
import { usePartySync } from './use-party-sync';

const fixtures = new PartyFixtureFactory();
const mocks = vi.hoisted(() => ({ party: null as PartyObservation | null }));
vi.mock('../../../game/party/shared/contexts/party-context', () => ({ useParty: () => mocks }));

describe('usePartySync', () => {
  it('updates the current summary from its native room projection', () => {
    // Arrange
    const currentParty = fixtures.createParty({ partyId: 1, status: PartyStatus.WAITING });
    const upsertParty = vi.fn();
    mocks.party = fixtures.createPartyObservation({ partyId: 1, status: PartyStatus.ACTIVE });
    // Act
    renderHook(() => usePartySync({ currentParty, upsertParty }));
    // Assert
    expect(upsertParty).toHaveBeenCalledExactlyOnceWith({ ...currentParty, status: PartyStatus.ACTIVE });
  });

  it.each(['absent', 'other-party', 'unchanged'] as const)(
    'does not replace a summary for a %s projection',
    (scenario) => {
      // Arrange
      const currentParty = fixtures.createParty({ partyId: 1 });
      const upsertParty = vi.fn();
      mocks.party =
        scenario === 'absent'
          ? null
          : fixtures.createPartyObservation({
              partyId: scenario === 'other-party' ? 2 : 1,
              status: scenario === 'other-party' ? PartyStatus.ACTIVE : currentParty.status,
            });
      // Act
      renderHook(() => usePartySync({ currentParty, upsertParty }));
      // Assert
      expect(upsertParty).not.toHaveBeenCalled();
    },
  );
});
