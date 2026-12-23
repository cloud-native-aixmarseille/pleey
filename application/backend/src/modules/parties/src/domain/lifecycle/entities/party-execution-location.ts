export interface PartyExecutionLocation {
  readonly processId: string | null;
  readonly mayCreate: boolean;
  readonly mayRecover: boolean;
}
