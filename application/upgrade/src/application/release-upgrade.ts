/** An exclusively owned upgrade session. Driver and transaction types stay outside application code. */
export interface ReleaseUpgradeSession {
  preflight(): Promise<void>;
  prepareSchema(): Promise<void>;
  convertData(): Promise<void>;
  completeSchema(): Promise<void>;
  initializeRuntime(): Promise<void>;
  verifyAndActivate(): Promise<void>;
}

export abstract class ReleaseUpgrade {
  abstract exclusively(work: (session: ReleaseUpgradeSession) => Promise<void>): Promise<void>;
}
