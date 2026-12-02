import type { Provider } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { AppEnvironment } from '@pleey/backend-configuration';
import { PaginationQueryNormalizer } from '@pleey/backend-primitives/pagination';
import { afterAll, beforeAll } from 'vitest';
import { DATABASE_CONNECTION_STRING } from '../database-connection-string.token.js';
import { PrismaService } from '../prisma-service.js';

type CleanupStep = (prisma: PrismaService) => Promise<void>;
type ProviderClass<TInstance> = new (...args: never[]) => TInstance;

export class PrismaIntegrationTestHarness<TRepository> {
  private testingModule: TestingModule | null = null;
  private prismaService: PrismaService | null = null;
  private repositoryInstance: TRepository | null = null;
  private readonly cleanupSteps: CleanupStep[] = [];

  constructor(
    private readonly repositoryType: ProviderClass<TRepository>,
    providers: Provider[] = [],
  ) {
    beforeAll(async () => {
      const testingModule = await Test.createTestingModule({
        providers: [
          PrismaService,
          { provide: DATABASE_CONNECTION_STRING, useValue: new AppEnvironment().getRequiredString('DATABASE_URL') },
          PaginationQueryNormalizer,
          ...providers,
          this.repositoryType,
        ],
      }).compile();

      await testingModule.init();

      const prismaService = testingModule.get(PrismaService);
      const repositoryInstance = testingModule.get(this.repositoryType);

      this.testingModule = testingModule;
      this.prismaService = prismaService;
      this.repositoryInstance = repositoryInstance;
    });

    afterAll(async () => {
      try {
        if (this.prismaService !== null) {
          for (const cleanupStep of this.cleanupSteps) {
            await cleanupStep(this.prismaService);
          }
        }
      } finally {
        if (this.testingModule !== null) {
          await this.testingModule.close();
        }
      }
    });
  }

  get prisma(): PrismaService {
    if (this.prismaService === null) {
      throw new Error('Prisma integration harness is not initialized yet.');
    }

    return this.prismaService;
  }

  get repository(): TRepository {
    if (this.repositoryInstance === null) {
      throw new Error('Prisma integration harness repository is not initialized yet.');
    }

    return this.repositoryInstance;
  }

  addCleanupStep(cleanupStep: CleanupStep): void {
    this.cleanupSteps.push(cleanupStep);
  }
}
