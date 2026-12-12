import { ReleaseUpgrade } from '../release-upgrade.js';

export class UpgradeInstallationUseCase {
  constructor(private readonly upgrade: ReleaseUpgrade) {}

  execute(signal: AbortSignal): Promise<void> {
    return this.upgrade.exclusively(async (session) => {
      signal.throwIfAborted();
      await session.preflight();
      signal.throwIfAborted();
      await session.prepareSchema();
      signal.throwIfAborted();
      await session.convertData();
      signal.throwIfAborted();
      await session.completeSchema();
      signal.throwIfAborted();
      await session.initializeRuntime();
      signal.throwIfAborted();
      await session.verifyAndActivate();
    });
  }
}
