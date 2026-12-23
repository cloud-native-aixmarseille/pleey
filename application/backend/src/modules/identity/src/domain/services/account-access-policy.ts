export class AccountAccessPolicy {
  isRegistered(
    account: { readonly deletedAt: Date | null; readonly banned: boolean; readonly isAnonymous: boolean } | undefined,
  ): boolean {
    return Boolean(account && !account.deletedAt && !account.banned && !account.isAnonymous);
  }
}
