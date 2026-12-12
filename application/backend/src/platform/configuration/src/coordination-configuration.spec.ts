import { describe, expect, it } from 'vitest';
import { AppEnvironment } from './app-environment.js';
import { CoordinationConfiguration } from './coordination-configuration.js';

describe('CoordinationConfiguration', () => {
  it('uses the controller-assigned version and shared namespaced queues while preserving the release version', () => {
    // Arrange
    const environment = new AppEnvironment({
      TEMPORAL_ADDRESS: 'temporal:7233',
      TEMPORAL_NAMESPACE: 'pleey',
      TEMPORAL_DEPLOYMENT_NAME: 'production/pleey-coordination',
      TEMPORAL_WORKER_BUILD_ID: 'release-abc123',
      APP_VERSION: '2.0.0',
    });
    // Act
    const settings = new CoordinationConfiguration(environment).read();
    // Assert
    expect(settings.buildId).toBe('release-abc123');
    expect(settings.deploymentName).toBe('production/pleey-coordination');
    expect(settings.taskQueue).toBe('production/pleey-coordination-coordination-v1');
    expect(environment.getRequiredString('APP_VERSION')).toBe('2.0.0');
  });
});
