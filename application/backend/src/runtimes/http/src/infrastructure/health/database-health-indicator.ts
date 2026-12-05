import { Injectable } from '@nestjs/common';
import { type HealthIndicatorResult, HealthIndicatorService } from '@nestjs/terminus';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { sql } from 'drizzle-orm';

@Injectable()
export class DatabaseHealthIndicator {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    private readonly indicators: HealthIndicatorService,
  ) {}
  async isHealthy(key: string): Promise<HealthIndicatorResult> {
    const indicator = this.indicators.check(key);
    try {
      await this.database.execute(sql`SELECT 1`);
      return indicator.up();
    } catch {
      return indicator.down({ code: 'DATABASE_UNAVAILABLE' });
    }
  }
}
