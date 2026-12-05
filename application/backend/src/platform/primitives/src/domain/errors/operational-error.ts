/** A technical failure with an unsettled outcome, never proof that a business command was rejected. */
export class OperationalError extends Error {
  constructor(
    readonly operation: string,
    options?: ErrorOptions,
  ) {
    super(operation, options);
    this.name = 'OperationalError';
  }
}
