export enum CoordinationOperationKind {
  DRAIN = 'DRAIN',
  TRANSFER = 'TRANSFER',
}

export interface CoordinationStart {
  readonly version: 1;
  readonly installationId: string;
  readonly operationId: string;
  readonly kind: CoordinationOperationKind;
}

/** Native workflow and queue implementations remain in their consuming runtimes. */
export abstract class PartyCoordinationDelivery {
  abstract read(operation: CoordinationStart): Promise<{ readonly terminal: boolean; readonly started: boolean }>;
  abstract accepted(operation: CoordinationStart): Promise<void>;
}
