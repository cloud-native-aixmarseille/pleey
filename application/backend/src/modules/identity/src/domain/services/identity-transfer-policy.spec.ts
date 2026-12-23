import { IdentityTransferChoice, IdentityTransferConflictKind, IdentityTransferState } from '@pleey/domain/identity';
import { describe, expect, it } from 'vitest';
import { IdentityTransferFixture } from '../../test-utils/fixtures/unit/identity-transfer.fixture.js';
import { IdentityTransferActionKind } from '../types/identity-transfer.js';
import { IdentityTransferPolicy } from './identity-transfer-policy.js';

describe('IdentityTransferPolicy', () => {
  const fixture = new IdentityTransferFixture();
  const policy = new IdentityTransferPolicy();

  it('prioritizes same-party consent over a second active-party conflict', () => {
    // Arrange
    const source = fixture.participation();
    const other = fixture.participation({ id: 'other', partyId: 'other-party' });
    const same = fixture.participation({ id: 'same', activePlayerClaim: false });
    // Act
    const decision = policy.next(fixture.view(), source, [other, same]);
    // Assert
    expect(decision).toMatchObject({
      state: IdentityTransferState.NEEDS_DECISION,
      action: null,
      consent: { conflict: { kind: IdentityTransferConflictKind.SAME_PARTY, target: same }, choice: null },
    });
  });

  it('transfers ended history without displacing an unrelated active participation', () => {
    // Arrange
    const source = fixture.participation({ activePlayerClaim: false });
    const other = fixture.participation({ id: 'other', partyId: 'other-party' });
    // Act + Assert
    expect(policy.next(fixture.view(), source, [other])).toMatchObject({
      state: IdentityTransferState.APPLYING,
      action: { kind: IdentityTransferActionKind.TRANSFER, source, target: null },
    });
  });

  it('accepts same-party consent only for keeping the account participation', () => {
    // Arrange
    const source = fixture.participation();
    const target = fixture.participation({ id: 'account' });
    const conflict = { kind: IdentityTransferConflictKind.SAME_PARTY, source, target };
    const view = fixture.view({ state: IdentityTransferState.NEEDS_DECISION, consent: { conflict, choice: null } });
    // Act
    const accepted = policy.decide(view, view.generation, IdentityTransferChoice.KEEP_ACCOUNT);
    // Assert
    expect(policy.decide(view, view.generation, IdentityTransferChoice.LEAVE_OTHER_PARTY)).toBeNull();
    expect(accepted).toMatchObject({
      state: IdentityTransferState.APPLYING,
      terminal: false,
      consent: { choice: IdentityTransferChoice.KEEP_ACCOUNT },
    });
    expect(policy.next({ ...view, ...accepted }, source, [target])).toMatchObject({
      action: { kind: IdentityTransferActionKind.KEEP_ACCOUNT },
    });
  });

  it.each([
    { name: 'controller changes', changed: { controllerGeneration: 2 } },
    { name: 'active claim changes', changed: { activePlayerClaim: false } },
    { name: 'participant changes', changed: { id: 'replacement' } },
    { name: 'party changes', changed: { partyId: 'replacement-party' } },
  ])('invalidates consent when the source $name', ({ changed }) => {
    // Arrange
    const source = fixture.participation();
    const target = fixture.participation({ id: 'account' });
    const conflict = { kind: IdentityTransferConflictKind.SAME_PARTY, source, target };
    // Act + Assert
    expect(
      policy.permits(
        { conflict, choice: IdentityTransferChoice.KEEP_ACCOUNT },
        { ...conflict, source: { ...source, ...changed } },
      ),
    ).toBe(false);
  });

  it.each([
    { partial: false, cancelled: IdentityTransferState.CANCELLED, expired: IdentityTransferState.EXPIRED },
    {
      partial: true,
      cancelled: IdentityTransferState.CANCELLED_PARTIAL,
      expired: IdentityTransferState.EXPIRED_PARTIAL,
    },
  ])('retains committed-effect evidence when stopping, partial=$partial', ({ partial, cancelled, expired }) => {
    // Arrange
    const view = fixture.view({ committedEffects: partial ? [fixture.committedEffect()] : [] });
    // Act + Assert
    expect(policy.decide(view, view.generation, IdentityTransferChoice.CANCEL)).toMatchObject({
      state: cancelled,
      terminal: true,
    });
    expect(policy.expiration(view)).toBe(expired);
    expect(view.committedEffects).toHaveLength(partial ? 1 : 0);
  });

  it('rejects stale cancellation and leaves completed transfers terminal', () => {
    // Arrange
    const view = fixture.view();
    const completed = fixture.view({ state: IdentityTransferState.COMPLETED });
    // Act + Assert
    expect(policy.decide(view, view.generation - 1, IdentityTransferChoice.CANCEL)).toBeNull();
    expect(policy.decide(completed, completed.generation, IdentityTransferChoice.CANCEL)).toBeNull();
    expect(policy.expiration(completed)).toBeNull();
  });
});
