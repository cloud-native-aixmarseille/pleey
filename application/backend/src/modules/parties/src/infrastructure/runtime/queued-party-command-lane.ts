import { OperationalError } from '@pleey/backend-primitives/errors';
import PQueue from 'p-queue';
import type { PartyCommandLane } from '../../application/shared/ports/party-command-lane.js';
import { PartyCommandNotAvailableError } from '../../domain/errors/party-command-not-available.error.js';

/** One instance belongs to one authoritative room. No parallel queue or per-process lock registry. */
export class QueuedPartyCommandLane implements PartyCommandLane {
  private readonly queue = new PQueue({ concurrency: 1 });
  private closed = false;
  private admitted = 0;
  private batch?: { readonly operation: unknown; append(input: unknown): Promise<unknown>; seal(): void };

  constructor(private readonly maximumPending: number) {
    if (!Number.isSafeInteger(maximumPending) || maximumPending < 1)
      throw new OperationalError('INVALID_PARTY_COMMAND_BUDGET');
  }

  run<T>(operation: () => Promise<T>): Promise<T> {
    this.batch?.seal();
    const refusal = this.refusal();
    if (refusal) return Promise.reject(refusal);
    this.admitted++;
    // Admission and add are synchronous. PQueue's timeout/signal options would release the
    // slot while SQL could still commit, so cancellation belongs outside this settlement.
    return this.queue.add(operation).finally(() => {
      this.admitted--;
    });
  }

  runBatched<Input, Output>(
    input: Input,
    operation: (inputs: readonly Input[]) => Promise<readonly PromiseSettledResult<Output>[]>,
  ): Promise<Output> {
    const refusal = this.refusal();
    if (refusal) return Promise.reject(refusal);
    this.admitted++;
    // The operation identity ties the erased private buffer to this call's input/output types.
    if (this.batch?.operation === operation)
      return (this.batch.append(input) as Promise<Output>).finally(() => {
        this.admitted--;
      });
    this.batch?.seal();
    const inputs: Input[] = [];
    const replies: PromiseWithResolvers<Output>[] = [];
    const batch = {
      operation,
      append: (value: unknown) => {
        const reply = Promise.withResolvers<Output>();
        inputs.push(value as Input);
        replies.push(reply);
        if (inputs.length === 64) batch.seal();
        return reply.promise;
      },
      seal: () => {
        if (this.batch === batch) this.batch = undefined;
      },
    };
    this.batch = batch;
    const pending = batch.append(input);
    // Coalesce one event-loop turn, without starting another scheduler or releasing PQueue's lane.
    void this.queue
      .add(async () => {
        await new Promise<void>((resolve) => setImmediate(resolve));
        batch.seal();
        const results = await operation(inputs);
        if (results.length !== inputs.length) throw new OperationalError('PARTY_BATCH_RESULT_MISMATCH');
        results.forEach((result, index) => {
          if (result.status === 'fulfilled') replies[index].resolve(result.value);
          else replies[index].reject(result.reason);
        });
      })
      .catch((error: unknown) => {
        batch.seal();
        for (const reply of replies) reply.reject(error);
      });
    return pending.finally(() => {
      this.admitted--;
    });
  }

  private refusal(): PartyCommandNotAvailableError | null {
    return this.closed || this.admitted >= this.maximumPending
      ? new PartyCommandNotAvailableError({ reason: this.closed ? 'authorityStopped' : 'commandQueueFull' })
      : null;
  }

  async close(): Promise<void> {
    this.closed = true;
    this.batch?.seal();
    this.queue.pause();
    this.queue.clear();
    await this.queue.onIdle();
  }
}
