export const PartyReceiptRetentionProvider = Symbol('PartyReceiptRetention');
export interface PartyReceiptRetention {
  removeSettled(input: { readonly minimumAgeMs: number; readonly limit: number }): Promise<number>;
}
