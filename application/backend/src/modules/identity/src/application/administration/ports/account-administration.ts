export enum AccountAdministrationOperation {
  LIST = 'list',
  CREATE = 'create',
  PROMOTE = 'promote',
  DEMOTE = 'demote',
  SUSPEND = 'suspend',
  REACTIVATE = 'reactivate',
  RECOVER = 'recover',
}

export enum AccountAdministrationResultKind {
  ACCOUNTS = 'accounts',
  ACCOUNT = 'account',
  COMPLETED = 'completed',
  RECOVERY = 'recovery',
}

export interface AdministratorCredentials {
  readonly email: string;
  readonly password: string;
}
export interface OwnershipConfirmation {
  readonly confirmed: boolean;
  readonly reference: string;
}
export interface AdministeredAccount {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  readonly role: string;
  readonly suspended: boolean;
}
export type AccountAdministrationCommand =
  | { readonly operation: AccountAdministrationOperation.LIST; readonly offset: number }
  | {
      readonly operation: AccountAdministrationOperation.CREATE;
      readonly email: string;
      readonly name: string;
      readonly password: string;
    }
  | {
      readonly operation:
        | AccountAdministrationOperation.PROMOTE
        | AccountAdministrationOperation.DEMOTE
        | AccountAdministrationOperation.SUSPEND
        | AccountAdministrationOperation.REACTIVATE;
      readonly userId: string;
    }
  | {
      readonly operation: AccountAdministrationOperation.RECOVER;
      readonly userId: string;
      readonly ownership: OwnershipConfirmation;
    };
export type AccountAdministrationResult =
  | {
      readonly kind: AccountAdministrationResultKind.ACCOUNTS;
      readonly accounts: readonly AdministeredAccount[];
      readonly total: number;
    }
  | { readonly kind: AccountAdministrationResultKind.ACCOUNT; readonly account: AdministeredAccount }
  | { readonly kind: AccountAdministrationResultKind.COMPLETED }
  | { readonly kind: AccountAdministrationResultKind.RECOVERY; readonly url: string; readonly expiresAt: Date };

/** One invocation's native session is private to the infrastructure adapter. */
export interface AccountAdministration {
  signIn(credentials: AdministratorCredentials): Promise<void>;
  signOut(): Promise<void>;
  execute(command: AccountAdministrationCommand): Promise<AccountAdministrationResult>;
}
export interface AdministratorRecovery {
  recover(
    userId: string,
  ): Promise<AccountAdministrationResult & { readonly kind: AccountAdministrationResultKind.RECOVERY }>;
}
