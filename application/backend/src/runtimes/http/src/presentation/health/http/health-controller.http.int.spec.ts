import { NodeAdapter } from '@nestjs/platform-node';
import 'reflect-metadata';
import { type INestApplication, Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ApplicationHealthIndicator } from '../../../infrastructure/health/application-health-indicator.js';
import { DatabaseHealthIndicator } from '../../../infrastructure/health/database-health-indicator.js';
import { APP_VERSION } from './app-version.token.js';
import { HealthController } from './health-controller.js';

const applicationHealthIndicator = {
  isLive: vi.fn(),
  isReady: vi.fn(),
};

const databaseHealthIndicator = {
  isHealthy: vi.fn(),
};

const applicationVersion = '1.2.3';

@Module({
  imports: [TerminusModule],
  controllers: [HealthController],
  providers: [
    {
      provide: ApplicationHealthIndicator,
      useValue: applicationHealthIndicator,
    },
    {
      provide: DatabaseHealthIndicator,
      useValue: databaseHealthIndicator,
    },
    {
      provide: APP_VERSION,
      useValue: applicationVersion,
    },
  ],
})
class TestHealthHttpModule {}

describe('HealthController', () => {
  let app: INestApplication;

  function arrangeHealthyIndicators() {
    vi.clearAllMocks();

    applicationHealthIndicator.isLive.mockReturnValue({
      application: {
        status: 'up',
      },
    });
    applicationHealthIndicator.isReady.mockReturnValue({
      application: {
        status: 'up',
      },
    });
    databaseHealthIndicator.isHealthy.mockResolvedValue({
      database: {
        status: 'up',
      },
    });
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [TestHealthHttpModule],
    }).compile();

    app = moduleRef.createNestApplication(new NodeAdapter());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('returns the configured application version on the public api path', async () => {
    // Arrange
    arrangeHealthyIndicators();

    // Act
    const response = await request(app.getHttpServer()).get('/api/version');

    // Assert
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ version: '1.2.3' });
  });

  it('returns a successful liveness response without checking dependencies', async () => {
    // Arrange
    arrangeHealthyIndicators();

    databaseHealthIndicator.isHealthy.mockResolvedValue({
      database: {
        status: 'down',
      },
    });

    // Act
    const response = await request(app.getHttpServer()).get('/healthz');

    // Assert
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      status: 'ok',
      info: {
        application: { status: 'up' },
      },
      error: {},
      details: {
        application: { status: 'up' },
      },
    });
    expect(applicationHealthIndicator.isLive).toHaveBeenCalledWith('application');
    expect(databaseHealthIndicator.isHealthy).not.toHaveBeenCalled();
  });

  it('returns service unavailable for readiness when the database check fails', async () => {
    // Arrange
    arrangeHealthyIndicators();

    databaseHealthIndicator.isHealthy.mockResolvedValue({
      database: {
        status: 'down',
      },
    });

    // Act
    const response = await request(app.getHttpServer()).get('/ready');

    // Assert
    expect(response.status).toBe(503);
    expect(response.body).toEqual({
      status: 'error',
      info: {
        application: { status: 'up' },
      },
      error: {
        database: { status: 'down' },
      },
      details: {
        application: { status: 'up' },
        database: { status: 'down' },
      },
    });
    expect(applicationHealthIndicator.isReady).toHaveBeenCalledWith('application');
    expect(databaseHealthIndicator.isHealthy).toHaveBeenCalledWith('database');
  });
});
