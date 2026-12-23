import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { ApplicationHealthIndicator } from '../../../infrastructure/health/application-health-indicator.js';
import { DatabaseHealthIndicator } from '../../../infrastructure/health/database-health-indicator.js';
import { HealthController } from '../../../presentation/health/http/health-controller.js';

@Module({
  imports: [TerminusModule],
  controllers: [HealthController],
  providers: [ApplicationHealthIndicator, DatabaseHealthIndicator],
})
export class HealthModule {}
