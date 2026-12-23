import { type BeforeApplicationShutdown, Inject, Injectable, type OnModuleDestroy, Optional } from '@nestjs/common';
import { type HealthIndicatorResult, HealthIndicatorService } from '@nestjs/terminus';
import { type ProcessReadiness, ProcessReadinessProvider } from '@pleey/backend-bootstrap/contracts';

@Injectable()
export class ApplicationHealthIndicator implements BeforeApplicationShutdown, OnModuleDestroy {
  private isShuttingDown = false;

  constructor(
    private readonly healthIndicatorService: HealthIndicatorService,
    @Optional() @Inject(ProcessReadinessProvider) private readonly processReadiness?: ProcessReadiness,
  ) {}

  onModuleDestroy(): void {
    this.markShuttingDown();
  }

  beforeApplicationShutdown(): void {
    this.markShuttingDown();
  }

  private markShuttingDown(): void {
    this.isShuttingDown = true;
  }

  isLive(key: string): HealthIndicatorResult {
    return this.healthIndicatorService.check(key).up();
  }

  isReady(key: string): HealthIndicatorResult {
    const indicator = this.healthIndicatorService.check(key);

    if (this.isShuttingDown) {
      return indicator.down({ reason: 'shutting_down' });
    }

    if (this.processReadiness && !this.processReadiness.isReady())
      return indicator.down({ reason: 'runtime_unavailable' });
    return indicator.up();
  }
}
