import { AppEnvironment } from '@pleey/backend-configuration';

export class PartiesConfiguration {
  constructor(private readonly environment: AppEnvironment) {}
  read() {
    return { partySessionRecoveryWindowMs: this.environment.getPositiveInteger('PARTY_SESSION_RECOVERY_WINDOW_MS') };
  }
}
