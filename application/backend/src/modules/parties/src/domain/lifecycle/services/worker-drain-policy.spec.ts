import { describe, expect, it } from 'vitest';
import { WorkerLifecycleFixture } from '../../../test-utils/fixtures/worker-lifecycle.fixture.js';
import { PartyTransferState } from '../enums/party-transfer-state.js';
import { WorkerDrainAction, WorkerDrainDeferral, WorkerDrainState } from '../enums/worker-drain-state.js';
import { WorkerDrainPolicy } from './worker-drain-policy.js';

describe('WorkerDrainPolicy', () => {
  it('retires completed rooms after removal intent even while capacity defers the drain', () => {
    // Arrange: the final serving worker cannot place its completed room elsewhere.
    const fixture = new WorkerLifecycleFixture();
    const policy = new WorkerDrainPolicy();
    const requested = fixture.worker({ drainId: fixture.request().operationId });

    // Act + Assert: release terminal execution without retiring a live party or an unrequested worker.
    expect(policy.mayRetireCompletedParty(requested, true)).toBe(true);
    expect(policy.mayRetireCompletedParty(requested, false)).toBe(false);
    expect(policy.mayRetireCompletedParty(fixture.worker(), true)).toBe(false);
  });

  it('bounds simultaneous handovers and stops starting them when cancellation or capacity uncertainty intervenes', () => {
    // Arrange
    const fixture = new WorkerLifecycleFixture();
    const policy = new WorkerDrainPolicy();
    const progressing = { action: WorkerDrainAction.KEEP, deferral: WorkerDrainDeferral.TRANSFERS_PENDING };
    const active = fixture.transfer();
    const completed = fixture.transfer({ id: 'completed', state: PartyTransferState.COMPLETED });
    const candidates = [
      { partyId: 'ended', generation: 1, ended: true },
      { partyId: 'waiting', generation: 2, ended: false },
      { partyId: 'later', generation: 3, ended: false },
    ];

    // Act + Assert: active destination reattachment still consumes a slot.
    const allowance = policy.transferAllowance(fixture.drain(), progressing, [active, completed]);
    expect(allowance).toBe(1);
    expect(policy.selectTransfers(candidates, allowance)).toEqual([candidates[1]]);
    expect(policy.transferAllowance(fixture.drain(), progressing, [active, active])).toBe(0);
    expect(policy.transferAllowance(fixture.drain({ cancellationRequested: true }), progressing, [])).toBe(0);
    expect(
      policy.transferAllowance(
        fixture.drain(),
        { action: WorkerDrainAction.KEEP, deferral: WorkerDrainDeferral.INVENTORY_UNAVAILABLE },
        [],
      ),
    ).toBe(0);
  });

  it('rejects a stale process or operation generation before accepting a drain', () => {
    // Arrange
    const fixture = new WorkerLifecycleFixture();
    const policy = new WorkerDrainPolicy();
    // Act + Assert
    expect(() =>
      policy.begin(fixture.worker({ platformReference: 'replacement-container' }), fixture.request(), null),
    ).toThrow();
    expect(() => policy.begin(fixture.worker({ generation: 2 }), fixture.request(), null)).toThrow();
    expect(policy.begin(fixture.worker(), fixture.request(), null).state).toBe(WorkerDrainState.REQUESTED);
  });

  it('treats missing or stale inventory as uncertainty, and unavailable workers as no destination capacity', () => {
    // Arrange
    const fixture = new WorkerLifecycleFixture();
    const policy = new WorkerDrainPolicy();
    // Act + Assert
    expect(policy.capacity('source', fixture.capacity({ complete: false }), 100, 50)).toBe(
      WorkerDrainDeferral.INVENTORY_UNAVAILABLE,
    );
    expect(policy.capacity('source', fixture.capacity(), 151, 50)).toBe(WorkerDrainDeferral.INVENTORY_UNAVAILABLE);
    expect(
      policy.capacity(
        'source',
        fixture.capacity({ workers: fixture.capacity().workers.map((worker) => ({ ...worker, available: false })) }),
        100,
        50,
      ),
    ).toBe(WorkerDrainDeferral.CAPACITY_UNAVAILABLE);
  });

  it('requires settled source execution in addition to committed successors', () => {
    // Arrange
    const fixture = new WorkerLifecycleFixture();
    const policy = new WorkerDrainPolicy();
    const transfer = fixture.transfer({ state: PartyTransferState.COMPLETED, sourceSettled: true });
    // Act + Assert
    expect(policy.completion(fixture.drain(), [transfer], fixture.settlement({ pendingPublications: 1 }))).toBe(
      WorkerDrainDeferral.SOURCE_NOT_SETTLED,
    );
    expect(policy.completion(fixture.drain(), [transfer], fixture.settlement())).toBeNull();
    expect(
      policy.completion(fixture.drain(), [{ ...transfer, state: PartyTransferState.ACTIVE }], fixture.settlement()),
    ).toBeNull();
  });

  it('requires each whole party to fit and rejects an overloaded final fleet even after the source becomes empty', () => {
    // Arrange
    const fixture = new WorkerLifecycleFixture();
    const policy = new WorkerDrainPolicy();
    const [source, destination] = fixture.capacity().workers;
    const split = fixture.capacity({
      workers: [
        {
          ...source,
          parties: 1,
          connections: 200,
          rooms: [{ partyId: 'large-party', roomId: 'large-room', connections: 200 }],
        },
        { ...destination, maximumConnections: 150 },
        { ...destination, workerInstanceId: 'other', maximumConnections: 150 },
      ],
    });
    // Act + Assert
    expect(policy.capacity('source', split, 100, 50)).toBe(WorkerDrainDeferral.CAPACITY_UNAVAILABLE);
    expect(
      policy.capacity(
        'source',
        {
          ...split,
          workers: split.workers.map((worker) =>
            worker.workerInstanceId === 'destination' ? { ...worker, maximumConnections: 250 } : worker,
          ),
        },
        100,
        50,
      ),
    ).toBeNull();
    expect(
      policy.capacity(
        'source',
        fixture.capacity({
          workers: [
            { ...source, parties: 0, connections: 0, rooms: [] },
            { ...destination, maximumConnections: 40 },
          ],
        }),
        100,
        50,
      ),
    ).toBe(WorkerDrainDeferral.CAPACITY_UNAVAILABLE);
    expect(
      policy.capacity(
        'source',
        fixture.capacity({
          workers: [
            { ...source, rooms: [{ partyId: 'large-party', roomId: 'large-room', connections: 200 }] },
            destination,
          ],
        }),
        100,
        50,
      ),
    ).toBe(WorkerDrainDeferral.INVENTORY_UNAVAILABLE);
  });

  it('finishes an incoming handover before draining that destination', () => {
    // Arrange
    const fixture = new WorkerLifecycleFixture();
    const policy = new WorkerDrainPolicy();
    const facts = {
      drain: fixture.drain({ state: WorkerDrainState.REQUESTED }),
      worker: fixture.worker(),
      transfers: [],
      capacity: fixture.capacity(),
      settlement: null,
      anotherDrainActive: false,
      unfinishedPartyOwners: [],
      competingTransfers: [fixture.transfer({ state: PartyTransferState.PREPARED })],
      nowMs: 100,
      maximumObservationAgeMs: 50,
    };
    // Act + Assert
    expect(policy.advance(facts)).toEqual({
      action: WorkerDrainAction.DEFER,
      deferral: WorkerDrainDeferral.TRANSFERS_PENDING,
    });
    expect(policy.advance({ ...facts, competingTransfers: [fixture.transfer()] }).action).toBe(WorkerDrainAction.DEFER);
    expect(policy.advance({ ...facts, competingTransfers: [] }).action).toBe(WorkerDrainAction.START);
  });

  it('defers cancellation across cutover and never restores the old party owner', () => {
    // Arrange
    const fixture = new WorkerLifecycleFixture();
    const policy = new WorkerDrainPolicy();
    const facts = {
      drain: fixture.drain({ cancellationRequested: true }),
      worker: fixture.worker(),
      transfers: [fixture.transfer()],
      capacity: fixture.capacity(),
      settlement: fixture.settlement(),
      anotherDrainActive: false,
      unfinishedPartyOwners: [],
      competingTransfers: [],
      nowMs: 100,
      maximumObservationAgeMs: 50,
    };
    // Act + Assert
    expect(policy.advance(facts).action).toBe(WorkerDrainAction.KEEP);
    expect(
      policy.advance({
        ...facts,
        transfers: [fixture.transfer({ state: PartyTransferState.COMPLETED, sourceSettled: true })],
      }).action,
    ).toBe(WorkerDrainAction.CANCEL);
  });
});
