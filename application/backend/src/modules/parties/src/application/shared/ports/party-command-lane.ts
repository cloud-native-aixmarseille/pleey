export interface PartyCommandBatchOptions {
  /** Receipts settle first; this work still holds the lane and owns handling its failures. */
  readonly afterAccepted?: () => Promise<void>;
  /** A collection hint only. Every input still requires fresh authorization and validation. */
  readonly flushAtSize?: number;
}

export interface PartyCommandLane {
  run<T>(operation: () => Promise<T>): Promise<T>;
  /** Read-only publication follows settled work without prematurely sealing its bounded command collection. */
  observe<T>(operation: () => Promise<T>): Promise<T>;
  /** Adjacent compatible commands may share one bounded mutation unit. run() is an ordering barrier. */
  runBatched<Input, Output>(
    input: Input,
    operation: (inputs: readonly Input[]) => Promise<readonly PromiseSettledResult<Output>[]>,
    options?: PartyCommandBatchOptions,
  ): Promise<Output>;
  /** Reject unstarted work and wait for actual transaction/projection settlement. */
  close(): Promise<void>;
}
export interface PartyCommandLaneFactory {
  create(): PartyCommandLane;
}
