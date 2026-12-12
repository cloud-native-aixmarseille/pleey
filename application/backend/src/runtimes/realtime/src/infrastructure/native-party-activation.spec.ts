import { matchMaker } from '@colyseus/core';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { NativePartyActivation } from './native-party-activation.js';

vi.mock('@colyseus/core', async (importOriginal) => {
  const native = await importOriginal<typeof import('@colyseus/core')>();
  return { ...native, matchMaker: { ...native.matchMaker, query: vi.fn(), createRoom: vi.fn() } };
});

describe('NativePartyActivation', () => {
  it('classifies a competing process acquiring authority before room publication as temporary unavailability', async () => {
    // Arrange: the lookup precedes another process winning the fenced creation.
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    vi.mocked(matchMaker.query).mockResolvedValue([]);
    // Colyseus asynchronous IPC carries the message without the original ServerError code.
    vi.mocked(matchMaker.createRoom).mockRejectedValue(new Error('PARTY_COMMAND_NOT_AVAILABLE'));
    const activation = new NativePartyActivation();
    // Act + Assert: admission can reconcile its original command instead of showing a terminal rejection.
    await expect(activation.activate(crypto.randomUUID())).rejects.toMatchObject({ code: 503 });
  });
});
