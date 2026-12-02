import { Module } from '@nestjs/common';
import { PrismaService } from '@pleey/backend-database/runtime';

/**
 * Shared database module exporting the Prisma service
 */
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class DatabaseModule {}
