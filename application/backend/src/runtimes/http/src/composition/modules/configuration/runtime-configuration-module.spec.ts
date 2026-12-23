import { NodeAdapter } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import { AppEnvironment } from '@pleey/backend-configuration';
import { createAppEnvironmentFixture } from '@pleey/backend-configuration/testing';
import { Capability } from '@pleey/domain/capabilities';
import request from 'supertest';
import { describe, expect, it, onTestFinished } from 'vitest';
import { AppConfigModule } from '../../../configuration/app-config.module.js';
import { loadAppRuntimeConfiguration } from '../../../configuration/load-app-runtime-configuration.js';
import { RuntimeConfigurationModule } from './runtime-configuration-module.js';

describe('RuntimeConfigurationModule', () => {
  it('serves only public settings without authentication or cache reuse', async () => {
    // Arrange
    const configuration = {
      ...loadAppRuntimeConfiguration(new AppEnvironment(createAppEnvironmentFixture()), {
        [Capability.EMAIL]: false,
        [Capability.MEDIA]: false,
        [Capability.IMPORTS]: false,
        [Capability.CAPTCHA]: false,
        [Capability.DISTRIBUTED_PARTIES]: false,
      }),
      feedbackUrl: 'https://example.test/feedback',
    };
    const module = await Test.createTestingModule({
      imports: [AppConfigModule.register(configuration), RuntimeConfigurationModule],
    }).compile();
    const app = module.createNestApplication(new NodeAdapter());
    onTestFinished(() => app.close());
    await app.init();
    // Act
    const response = await request(app.getHttpServer()).get('/api/runtime-config').expect(200);
    // Assert
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toEqual({
      contractVersion: 1,
      appVersion: configuration.applicationVersion,
      feedbackUrl: configuration.feedbackUrl,
      capabilities: configuration.capabilities,
    });
  });
});
