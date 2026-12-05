export interface PartyCommandLane {
  run<T>(operation: () => Promise<T>): Promise<T>;
  /** Adjacent compatible commands may share one bounded mutation unit. run() is an ordering barrier. */
  runBatched<Input, Output>(
    input: Input,
    operation: (inputs: readonly Input[]) => Promise<readonly PromiseSettledResult<Output>[]>,
  ): Promise<Output>;
  /** Reject unstarted work and wait for actual transaction/projection settlement. */
  close(): Promise<void>;
}
export interface PartyCommandLaneFactory {
  create(): PartyCommandLane;
}
