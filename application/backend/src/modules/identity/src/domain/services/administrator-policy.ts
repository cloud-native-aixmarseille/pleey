import { AccountRole } from '../enums/account-role.js';

interface AdministratorState {
  readonly role: string;
  readonly banned: boolean;
  readonly isAnonymous: boolean;
  readonly deletedAt: Date | null;
}

/** Installation administration is independent of organization ownership and party hosting. */
export class AdministratorPolicy {
  isEnabled(state: AdministratorState): boolean {
    return (
      state.role.split(',').includes(AccountRole.ADMINISTRATOR) &&
      !state.banned &&
      !state.isAnonymous &&
      state.deletedAt === null
    );
  }

  mayChange(current: AdministratorState, replacement: AdministratorState, enabledCount: number): boolean {
    return !this.isEnabled(current) || this.isEnabled(replacement) || enabledCount > 1;
  }
}
