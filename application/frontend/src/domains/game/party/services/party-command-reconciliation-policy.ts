import { PartyCommandKind, type PartyRealtimeCommand } from '@pleey/domain/party';

export class PartyCommandReconciliationPolicy {
  canSubmit(kind: PartyCommandKind, canControl: boolean): boolean {
    return kind === PartyCommandKind.CONTROL || canControl;
  }

  canReload(unresolved: boolean, timedPlay: boolean): boolean {
    return !unresolved && !timedPlay;
  }

  canSettleRejection(wasUncertain: boolean, certainRejection: boolean): boolean {
    // A later rejection cannot prove that the original, uncertain attempt had no effect.
    return !wasUncertain && certainRejection;
  }

  observesAnswer(
    command: PartyRealtimeCommand | undefined,
    roundExecutionId: string,
    selectedActionId: string,
  ): boolean {
    return (
      command?.kind === PartyCommandKind.ANSWER &&
      command.roundExecutionId === roundExecutionId &&
      command.selectedActionId === selectedActionId
    );
  }
}
