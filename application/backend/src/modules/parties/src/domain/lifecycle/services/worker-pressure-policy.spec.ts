import { describe, expect, it } from 'vitest';
import { WorkerLifecycleFixture } from '../../../test-utils/fixtures/worker-lifecycle.fixture.js';
import { WorkerPressurePolicy } from './worker-pressure-policy.js';

describe('WorkerPressurePolicy', () => {
  it('requires continuous pressure from the same incarnation and generation', () => {
    // Arrange
    const fixture = new WorkerLifecycleFixture();
    const policy = new WorkerPressurePolicy();
    // Act + Assert
    let observation = policy.observe(fixture.pressureCapacity({ observedAtMs: 0 }), new Map());
    for (const observedAtMs of [10000, 20000])
      observation = policy.observe(fixture.pressureCapacity({ observedAtMs }), observation.observations);
    expect(observation.sources).toEqual([]);
    observation = policy.observe(fixture.pressureCapacity({ observedAtMs: 30000 }), observation.observations);
    expect(observation.sources).toEqual(['source']);
    const changed = fixture.pressureCapacity({ observedAtMs: 31000 });
    expect(
      policy.observe(
        {
          ...changed,
          workers: changed.workers.map((worker) => ({ ...worker, generation: 2 })),
        },
        observation.observations,
      ).sources,
    ).toEqual([]);
    expect(policy.observe(fixture.pressureCapacity({ observedAtMs: 41001 }), observation.observations).sources).toEqual(
      [],
    );
    expect(policy.observe({ ...changed, complete: false }, observation.observations).observations.size).toBe(0);
    expect(policy.observe(fixture.capacity(), observation.observations).observations.size).toBe(0);
  });

  it('moves one whole party only when fresh capacity leaves destination headroom', () => {
    // Arrange
    const fixture = new WorkerLifecycleFixture();
    const policy = new WorkerPressurePolicy();
    const fleet = fixture.pressureCapacity();
    const facts = {
      fleet,
      sources: ['source'],
      workers: [fixture.worker(), fixture.worker({ id: 'destination' })],
      transferPending: false,
      ownership: [],
      lastTransferAtMs: null,
      nowMs: 100,
    };
    // Act + Assert
    expect(policy.select(facts)?.room.partyId).toBe('large-party');
    expect(policy.select({ ...facts, sources: [] })).toBeNull();
    expect(policy.select({ ...facts, transferPending: true })).toBeNull();
    expect(policy.select({ ...facts, ownership: [{ workerInstanceId: 'source', expiresAtMs: 99 }] })).toBeNull();
    expect(policy.select({ ...facts, nowMs: 10101 })).toBeNull();
    expect(policy.select({ ...facts, lastTransferAtMs: 99 })).toBeNull();
    expect(
      policy.select({ ...facts, workers: [fixture.worker({ drainId: 'requested-drain' }), facts.workers[1]] }),
    ).toBeNull();
    expect(
      policy.select({
        ...facts,
        fleet: {
          ...fleet,
          workers: fleet.workers.map((worker) =>
            worker.workerInstanceId === 'destination' ? { ...worker, maximumConnections: 100 } : worker,
          ),
        },
      }),
    ).toBeNull();
    expect(
      policy.select({
        ...facts,
        fleet: {
          ...fleet,
          workers: fleet.workers.map((worker) => ({ ...worker, generation: 2 })),
        },
      }),
    ).toBeNull();
  });
});
