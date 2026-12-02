import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import type { App } from 'supertest/types';
import { describe, expect, it } from 'vitest';
import { HttpRuntimeModule } from '../src/composition/http-runtime-module.js';
import { loadAppRuntimeConfiguration } from '../src/configuration/load-app-runtime-configuration.js';

const backendRootDir = resolve(__dirname, '..');

function ensureE2eTestEnvironment() {
  process.env.JWT_SECRET = process.env.JWT_SECRET ?? 'test_jwt_secret_only_for_tests';
  process.env.DATABASE_URL = process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/pleey_test';
}

describe('HttpRuntimeModule (e2e)', () => {
  async function arrangeApp() {
    ensureE2eTestEnvironment();
    const originalCwd = process.cwd();

    process.chdir(backendRootDir);

    try {
      const moduleFixture: TestingModule = await Test.createTestingModule({
        imports: [HttpRuntimeModule.register(loadAppRuntimeConfiguration())],
      }).compile();

      const app = moduleFixture.createNestApplication();
      await app.init();

      return {
        app,
        restoreCwd: () => {
          process.chdir(originalCwd);
        },
      };
    } catch (error) {
      process.chdir(originalCwd);
      throw error;
    }
  }

  it('should be defined', async () => {
    // Arrange + Act
    const { app, restoreCwd }: { app: INestApplication<App>; restoreCwd: () => void } = await arrangeApp();

    // Assert
    try {
      expect(app).toBeDefined();
    } finally {
      await app.close();
      restoreCwd();
    }
  });
});
