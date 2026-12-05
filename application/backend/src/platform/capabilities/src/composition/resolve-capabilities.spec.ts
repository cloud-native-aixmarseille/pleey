import { AppEnvironment } from '@pleey/backend-configuration';
import { Capability } from '@pleey/domain/capabilities';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { closeCapabilityProvider, resolveCapabilities } from './resolve-capabilities.js';

describe('Startup capabilities', () => {
  it('resolves validated native flags once and keeps disabled capabilities unavailable', async () => {
    // Arrange
    onTestFinished(async () => {
      vi.unstubAllEnvs();
      await closeCapabilityProvider();
    });
    vi.stubEnv('PLEEY_CAPABILITY_EMAIL', 'true');
    vi.stubEnv('PLEEY_CAPABILITY_MEDIA', 'false');
    vi.stubEnv('PLEEY_CAPABILITY_IMPORTS', undefined);
    vi.stubEnv('PLEEY_CAPABILITY_CAPTCHA', undefined);
    vi.stubEnv('PLEEY_CAPABILITY_DISTRIBUTED_PARTIES', undefined);
    // Act
    const capabilities = await resolveCapabilities(new AppEnvironment());
    // Assert
    expect(capabilities.values).toEqual({
      [Capability.EMAIL]: true,
      [Capability.MEDIA]: false,
      [Capability.IMPORTS]: false,
      [Capability.CAPTCHA]: false,
      [Capability.DISTRIBUTED_PARTIES]: false,
    });
    vi.stubEnv('PLEEY_CAPABILITY_EMAIL', 'false');
    expect(capabilities.isEnabled(Capability.EMAIL)).toBe(true);
    expect(() => capabilities.require(Capability.IMPORTS)).toThrow('CAPABILITY_DISABLED');
    expect(Object.isFrozen(capabilities.values)).toBe(true);
  });

  it.each([
    ['PLEEY_CAPABILITY_EMAIL', ''],
    ['PLEEY_CAPABILITY_EMAIL', 'enabled'],
    ['PLEEY_CAPABILITY_EMIAL', 'true'],
    ['PLEEY_CAPABILITY_DISTRIBUTED_PARTIES', 'true'],
  ])('rejects explicit invalid configuration %s=%s before composing clients', async (key, value) => {
    // Arrange
    onTestFinished(async () => {
      vi.unstubAllEnvs();
      await closeCapabilityProvider();
    });
    vi.stubEnv(key, value);
    // Act + Assert
    await expect(resolveCapabilities(new AppEnvironment())).rejects.toThrow();
  });
});
