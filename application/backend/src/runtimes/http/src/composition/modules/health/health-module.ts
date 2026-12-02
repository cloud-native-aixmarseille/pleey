import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { ApplicationHealthIndicator } from '../../../infrastructure/health/application-health-indicator.js';
import { PrismaHealthIndicator } from '../../../infrastructure/health/prisma-health-indicator.js';
import { HealthController } from '../../../presentation/health/http/health-controller.js';
import { DatabaseModule } from '../database/database-module.js';

@Module({
  imports: [TerminusModule, DatabaseModule],
  controllers: [HealthController],
  providers: [ApplicationHealthIndicator, PrismaHealthIndicator],
})
export class HealthModule {}
