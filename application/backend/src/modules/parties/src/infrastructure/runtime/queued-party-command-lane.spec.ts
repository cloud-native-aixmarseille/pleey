import { describe, expect, it, vi } from 'vitest';
import { QueuedPartyCommandLane } from './queued-party-command-lane.js';

describe('QueuedPartyCommandLane', () => {
  it('holds a lane through an uncertain caller outcome and rejects overflow before allocating work', async () => {
    // Arrange
    const lane = new QueuedPartyCommandLane(2);
    const transaction = Promise.withResolvers<string>();
    const projection = Promise.withResolvers<void>();
    const events: string[] = [];
    // Act + Assert
    const first = lane.run(async () => {
      const result = await transaction.promise;
      events.push('committed');
      await projection.promise;
      return result;
    });
    const second = lane.run(async () => {
      events.push('second');
    });
    const overflow = vi.fn(async () => {});
    await expect(lane.run(overflow)).rejects.toThrow();
    expect(overflow).not.toHaveBeenCalled();
    // A caller can stop waiting, but the operation remains in the same lane.
    expect(await Promise.race([first, Promise.resolve('unknown')])).toBe('unknown');
    expect(events).toEqual([]);
    transaction.resolve('accepted');
    await vi.waitFor(() => expect(events).toEqual(['committed']));
    projection.resolve();
    await expect(first).resolves.toBe('accepted');
    await second;
    expect(events).toEqual(['committed', 'second']);
    await lane.close();
  });

  it('settles unstarted commands on closure without releasing an in-flight transaction', async () => {
    // Arrange
    const lane = new QueuedPartyCommandLane(3);
    const transaction = Promise.withResolvers<void>();
    // Act + Assert
    const first = lane.run(() => transaction.promise);
    const unstarted = vi.fn(async () => {});
    const queued = lane.run(unstarted);
    let stopped = false;
    const shutdown = lane.close().then(() => {
      stopped = true;
    });
    await expect(queued).rejects.toMatchObject({ name: 'AbortError' });
    await expect(lane.run(unstarted)).rejects.toThrow();
    expect(stopped).toBe(false);
    expect(unstarted).not.toHaveBeenCalled();
    transaction.resolve();
    await first;
    await shutdown;
    expect(stopped).toBe(true);
  });

  it('batches adjacent answers without crossing host barriers or exceeding per-command admission', async () => {
    // Arrange: the SQL commit is held while a host command and another answer arrive.
    const lane = new QueuedPartyCommandLane(4);
    const commit = Promise.withResolvers<void>();
    const events: string[] = [];
    const accept = async (inputs: readonly number[]) => {
      await commit.promise;
      events.push(inputs.join(','));
      return inputs.map((value) => ({ status: 'fulfilled' as const, value }));
    };
    const first = lane.runBatched(1, accept);
    const second = lane.runBatched(2, accept);
    const host = lane.run(async () => {
      events.push('host');
    });
    const afterHost = lane.runBatched(3, accept);

    // Act + Assert: capacity counts answers, and no receipt is returned before commit.
    await expect(lane.runBatched(4, accept)).rejects.toThrow();
    expect(await Promise.race([first, Promise.resolve('unknown')])).toBe('unknown');
    expect(events).toEqual([]);
    commit.resolve();
    expect(await Promise.all([first, second, host, afterHost])).toEqual([1, 2, undefined, 3]);
    expect(events).toEqual(['1,2', 'host', '3']);
    await lane.close();
  });

  it('rejects every unstarted batched answer on shutdown', async () => {
    // Arrange
    const lane = new QueuedPartyCommandLane(3);
    const commit = Promise.withResolvers<void>();
    const active = lane.run(() => commit.promise);
    const accept = vi.fn(async (inputs: readonly number[]) =>
      inputs.map((value) => ({ status: 'fulfilled' as const, value })),
    );
    const answers = Promise.allSettled([lane.runBatched(1, accept), lane.runBatched(2, accept)]);
    // Act
    const closing = lane.close();
    // Assert
    expect(await answers).toMatchObject([
      { status: 'rejected', reason: { name: 'AbortError' } },
      { status: 'rejected', reason: { name: 'AbortError' } },
    ]);
    expect(accept).not.toHaveBeenCalled();
    commit.resolve();
    await active;
    await closing;
  });
});
