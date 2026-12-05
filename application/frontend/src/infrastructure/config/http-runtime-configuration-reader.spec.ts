import { describe, expect, it, vi } from 'vitest';
import { ClientUpdateRequiredError } from '../../domains/shared/errors/client-update-required-error';
import { RuntimeConfigurationUnavailableError } from '../../domains/shared/errors/runtime-configuration-unavailable-error';
import { runtimeConfigurationFixture } from '../../test-utils/fixtures/runtime-configuration-fixture';
import { HttpRuntimeConfigurationReader } from './http-runtime-configuration-reader';

describe('HttpRuntimeConfigurationReader', () => {
  it('loads public settings without retaining extra server data', async () => {
    // Arrange
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        capabilities: runtimeConfigurationFixture.capabilities,
        contractVersion: 1,
        appVersion: '1.2.3',
        feedbackUrl: 'https://example.test/feedback',
        ignored: 'unused',
      }),
    );
    // Act + Assert
    try {
      const configuration = await new HttpRuntimeConfigurationReader().load();
      expect(configuration).toEqual({
        capabilities: runtimeConfigurationFixture.capabilities,
        appVersion: '1.2.3',
        feedbackUrl: 'https://example.test/feedback',
      });
    } finally {
      fetch.mockRestore();
    }
  });

  it.each([
    null,
    { contractVersion: 2, appVersion: '1', feedbackUrl: '' },
    { capabilities: runtimeConfigurationFixture.capabilities, contractVersion: 1, appVersion: '', feedbackUrl: '' },
    {
      capabilities: runtimeConfigurationFixture.capabilities,
      contractVersion: 1,
      appVersion: '1',
      feedbackUrl: 'javascript:alert(1)',
    },
    {
      capabilities: runtimeConfigurationFixture.capabilities,
      contractVersion: 1,
      appVersion: '1',
      feedbackUrl: 'https://user:password@example.test',
    },
  ])('rejects malformed or incompatible settings: %j', async (payload) => {
    // Arrange
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(payload));
    // Act + Assert
    try {
      await expect(new HttpRuntimeConfigurationReader().load()).rejects.toBeInstanceOf(
        payload?.contractVersion === 2 ? ClientUpdateRequiredError : RuntimeConfigurationUnavailableError,
      );
    } finally {
      fetch.mockRestore();
    }
  });

  it('allows a new attempt after a failed request', async () => {
    // Arrange
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(
        Response.json({
          capabilities: runtimeConfigurationFixture.capabilities,
          contractVersion: 1,
          appVersion: '1',
          feedbackUrl: '',
        }),
      );
    const reader = new HttpRuntimeConfigurationReader();
    // Act + Assert
    try {
      const firstAttempt = reader.load();
      await expect(firstAttempt).rejects.toBeInstanceOf(RuntimeConfigurationUnavailableError);
      const retry = reader.load();
      await expect(retry).resolves.toEqual({
        capabilities: runtimeConfigurationFixture.capabilities,
        appVersion: '1',
        feedbackUrl: '',
      });
    } finally {
      fetch.mockRestore();
    }
  });
});
