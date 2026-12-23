import { Global, type INestApplication, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { CapabilityModule } from '@pleey/backend-capabilities/infrastructure';
import { createStartupCapabilitiesFixture } from '@pleey/backend-capabilities/testing';
import { AppEnvironment } from '@pleey/backend-configuration';
import { DrizzleRequestLimiter } from '@pleey/backend-database/limits';
import { getDrizzleToken } from '@pleey/backend-database/runtime';
import { games, parties, partyParticipants } from '@pleey/backend-database/schema';
import { importFailureQueue, importQueue } from '@pleey/backend-games/deployment';
import { IdentityMaintenanceFixture } from '@pleey/backend-identity/testing';
import { PgBoss } from '@pleey/backend-jobs/runtime';
import { mediaJobQueues } from '@pleey/backend-media/infrastructure';
import { partyRuntimeQueue } from '@pleey/backend-parties/infrastructure';
import type { CapabilityValues } from '@pleey/domain/capabilities';
import { DEFAULT_PARTY_SETTINGS } from '@pleey/domain/party';
import { createHttpRuntime } from '../../../composition/create-http-runtime.js';
import { loadAppRuntimeConfiguration } from '../../../configuration/load-app-runtime-configuration.js';

@Global()
@Module({})
class FixtureResources {}

export class HttpRuntimeFixture {
  readonly identity = new IdentityMaintenanceFixture();
  readonly capabilities;
  readonly configuration;
  constructor(options: { capabilities?: Partial<CapabilityValues>; environment?: NodeJS.ProcessEnv } = {}) {
    this.capabilities = createStartupCapabilitiesFixture(options.capabilities);
    this.configuration = loadAppRuntimeConfiguration(
      new AppEnvironment({
        APP_VERSION: '0.0.0-qualification',
        BETTER_AUTH_SECRET: 'test-authentication-secret-at-least-32-bytes',
        FRONTEND_URL: 'http://localhost:3000',
        FRONTEND_REQUIRE_HTTPS: 'false',
        ...options.environment,
      }),
      this.capabilities.values,
    );
  }
  application!: INestApplication;

  async open(url?: string) {
    await this.identity.open(url);
    await this.identity.jobs.createQueue(partyRuntimeQueue.name, partyRuntimeQueue.options);
    for (const queue of [importFailureQueue, importQueue, ...mediaJobQueues])
      await this.identity.jobs.createQueue(queue.name, queue.options);
    const runtime = createHttpRuntime(this.configuration);
    const module = await Test.createTestingModule({
      imports: [
        {
          module: FixtureResources,
          global: true,
          providers: [
            { provide: getDrizzleToken(), useValue: this.identity.database },
            { provide: PgBoss, useValue: this.identity.jobs },
          ],
          exports: [getDrizzleToken(), PgBoss],
        },
        CapabilityModule.register(this.capabilities),
        runtime.module,
      ],
    }).compile();
    this.application = module.createNestApplication(runtime.http.adapter, {
      logger: false,
      bodyParser: runtime.http.bodyParser,
    });
    runtime.http.configure(this.application);
    await this.application.init();
    return this;
  }

  async close() {
    try {
      await this.application?.close();
    } finally {
      await this.identity.close();
    }
  }

  async privateParty(hostId: string) {
    const project = await this.identity.database.query.projects.findFirst();
    if (!project) throw new Error('Expected native default workspace');
    const [game] = await this.identity.database
      .insert(games)
      .values({ projectId: project.id, type: 'quiz', title: 'Private party entry' })
      .returning();
    const [party] = await this.identity.database
      .insert(parties)
      .values({
        gameId: game.id,
        hostId,
        pin: '123456',
        isPrivate: true,
        passwordResetRequired: true,
        settings: DEFAULT_PARTY_SETTINGS,
        themeDocument: {},
      })
      .returning();
    return party;
  }

  async admitForEntry(partyId: string, userId: string) {
    await this.identity.database.insert(partyParticipants).values({ partyId, userId, displayName: 'Admitted guest' });
  }

  async exhaustEntryAllowance(userId: string) {
    const limiter = new DrizzleRequestLimiter(
      this.identity.database,
      this.configuration.identity.authentication.secret,
      { namespace: 'party-entry-v1', points: 30, durationSeconds: 60 },
    );
    await Promise.all(Array.from({ length: 30 }, () => limiter.consume(userId)));
  }
}
