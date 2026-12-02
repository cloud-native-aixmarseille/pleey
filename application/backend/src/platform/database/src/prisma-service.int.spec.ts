import { Test, type TestingModule } from '@nestjs/testing';
import { AppEnvironment } from '@pleey/backend-configuration';
import { describe, expect, it } from 'vitest';
import { DATABASE_CONNECTION_STRING } from './database-connection-string.token.js';
import { Prisma } from './generated/client.js';
import { PrismaService } from './prisma-service.js';

const hasDatabase = Boolean((process.env.DATABASE_URL ?? '').trim());
const describeIfDatabase = hasDatabase ? describe : describe.skip;

describeIfDatabase('PrismaService', () => {
  it('connects and can run a simple query', async () => {
    // Arrange
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PrismaService,
        { provide: DATABASE_CONNECTION_STRING, useValue: new AppEnvironment().getRequiredString('DATABASE_URL') },
      ],
    }).compile();
    await module.init();

    const prisma = module.get(PrismaService);

    // Act + Assert
    try {
      await expect(prisma.$queryRaw(Prisma.sql`SELECT 1 as ok`)).resolves.toBeDefined();
    } finally {
      await module.close();
    }
  });
});
