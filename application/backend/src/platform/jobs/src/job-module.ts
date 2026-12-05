import {
  type BeforeApplicationShutdown,
  type DynamicModule,
  Inject,
  Injectable,
  Logger,
  Module,
  type OnModuleInit,
} from '@nestjs/common';
import { getDrizzleToken, type PostgresDatabase } from '@pleey/backend-database/runtime';
import { PgBoss } from 'pg-boss';
import { createJobClient, type JobClientOptions } from './create-job-client.js';
import { startJobClient } from './start-job-client.js';

const JobConfigurationProvider = Symbol('JobConfiguration');

interface JobModuleOptions extends JobClientOptions {
  readonly requiredQueues: readonly string[];
}

@Injectable()
class JobClientLifecycle implements OnModuleInit, BeforeApplicationShutdown {
  private readonly logger = new Logger(JobClientLifecycle.name);

  constructor(
    @Inject(PgBoss) private readonly client: PgBoss,
    @Inject(JobConfigurationProvider) private readonly configuration: JobModuleOptions,
  ) {
    // Native errors may carry SQL values or delivery data. Diagnostics never copy their raw payloads.
    this.client.on('error', () => this.logger.error('DURABLE_JOBS_OPERATION_FAILED'));
    this.client.on('warning', () => this.logger.warn('DURABLE_JOBS_OPERATION_WARNING'));
  }

  async onModuleInit(): Promise<void> {
    await startJobClient(this.client, this.configuration.requiredQueues);
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.client.stop({ close: false, graceful: true, timeout: 20_000 });
  }
}

@Module({})
export class JobModule {
  static register(configuration: JobModuleOptions): DynamicModule {
    return {
      module: JobModule,
      global: true,
      providers: [
        { provide: JobConfigurationProvider, useValue: configuration },
        {
          provide: PgBoss,
          inject: [getDrizzleToken()],
          useFactory: (database: PostgresDatabase) => createJobClient(database, configuration),
        },
        JobClientLifecycle,
      ],
      exports: [PgBoss],
    };
  }
}
