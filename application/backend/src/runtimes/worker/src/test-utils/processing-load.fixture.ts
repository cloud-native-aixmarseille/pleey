import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { Global, Module } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { type Database, getDrizzleToken } from '@pleey/backend-database/runtime';
import {
  importSubmissions,
  mediaProcessingSubmissions,
  organizationMembers,
  organizations,
  projects,
  users,
} from '@pleey/backend-database/schema';
import { FileStorage } from '@pleey/backend-file-storage/contracts';
import { FileStorageModule, FileStorageProvider } from '@pleey/backend-file-storage/infrastructure';
import { FileStorageFixture } from '@pleey/backend-file-storage/testing';
import { ImportInputStore, ImportSubmissionIdentifier } from '@pleey/backend-games/application';
import { importFailureQueue, importMaintenanceQueue, importQueue } from '@pleey/backend-games/infrastructure';
import { ImportSubmissionStore } from '@pleey/backend-games/testing';
import { createJobClient, JobClientMode, PgBoss } from '@pleey/backend-jobs/runtime';
import {
  MediaProcessingFiles,
  MediaProcessingStore,
  MediaProcessingSubmissionIdentifier,
} from '@pleey/backend-media/application';
import { MEDIA_PROCESSING_QUEUE, mediaJobQueues } from '@pleey/backend-media/infrastructure';
import { GameType } from '@pleey/domain/game';
import type { UserId } from '@pleey/domain/identity';
import { OrganizationRole } from '@pleey/domain/organization';
import { ProcessingStatus } from '@pleey/domain/processing';
import type { ProjectId } from '@pleey/domain/project';
import { ThemeMediaTarget } from '@pleey/domain/theme';
import { count, eq, sql } from 'drizzle-orm';
import sharp from 'sharp';
import { v7 as uuidv7 } from 'uuid';
import { vi } from 'vitest';
import { ImportProcessingModule } from '../composition/import-processing-module.js';
import { MediaProcessingModule } from '../composition/media-processing-module.js';

@Global()
@Module({})
class ProcessingLoadResources {}

/** Real bounded processing shares the game's pool/event loop, as in the bundle image. */
export class ProcessingLoadFixture {
  private module?: TestingModule;
  private organizationId?: string;
  private readCount = 0;
  private readDelayMs = 0;
  private files?: FileStorageFixture;
  private jobs?: PgBoss;
  private database?: Database;
  readonly failures: Error[] = [];

  async prepare(
    database: Database,
    {
      submissions = 20,
      persistQueueStats = false,
      retryDelaySeconds,
    }: { submissions?: number; persistQueueStats?: boolean; retryDelaySeconds?: number } = {},
  ): Promise<void> {
    this.database = database;
    this.files = await FileStorageFixture.create();
    const files = this.files;
    const migrator = createJobClient(database, {
      mode: JobClientMode.MIGRATION,
      instanceName: 'processing-load-migration',
    });
    migrator.on('error', (error) => {
      this.failures.push(error);
    });
    try {
      await migrator.start();
      for (const queue of [importFailureQueue, importQueue, importMaintenanceQueue, ...mediaJobQueues]) {
        await migrator.createQueue(queue.name, queue.options);
        if (
          retryDelaySeconds !== undefined &&
          (queue.name === importQueue.name || queue.name === MEDIA_PROCESSING_QUEUE)
        ) {
          await migrator.updateQueue(queue.name, { retryDelay: retryDelaySeconds });
        }
      }
    } finally {
      await migrator.stop();
    }
    this.jobs = createJobClient(database, {
      mode: JobClientMode.WORKER,
      instanceName: 'processing-load',
      persistQueueStats,
    });
    this.jobs.on('error', (error) => {
      this.failures.push(error);
    });
    await this.jobs.start();
    this.module = await this.consumerModule();
    const [organization] = await database.insert(organizations).values({ name: 'Processing load' }).returning();
    this.organizationId = organization.id;
    const [user] = await database
      .insert(users)
      .values({ username: 'Load editor', email: 'processing-load@example.test' })
      .returning();
    await database
      .insert(organizationMembers)
      .values({ organizationId: organization.id, userId: user.id, role: OrganizationRole.OWNER });
    const [project] = await database
      .insert(projects)
      .values({ name: 'Processing load', organizationId: organization.id })
      .returning();
    const text = Buffer.from(
      Array.from(
        { length: 500 },
        (_, index) => `Prompt: Load question ${index + 1}\n- [x] Correct\n- [ ] Incorrect`,
      ).join('\n\n'),
    );
    const image = await sharp({ create: { width: 3200, height: 1800, channels: 3, background: '#456789' } })
      .png()
      .toBuffer();
    for (let index = 0; index < submissions; index++) {
      const input = await this.module
        .get(ImportInputStore)
        .stage({ fileName: 'load.txt', readChunks: () => files.source(text) });
      await this.module.get(ImportSubmissionStore).accept(
        {
          id: new ImportSubmissionIdentifier().parse(uuidv7()),
          userId: user.id as UserId,
          projectId: project.id as ProjectId,
          gameType: GameType.Quiz,
          title: `Load ${index}`,
          description: null,
          fileName: 'load.txt',
        },
        input,
      );
      const media = await this.module
        .get(MediaProcessingFiles)
        .stage(this.files.source(image), 'image/png', 5 * 1024 * 1024);
      await this.module.get(MediaProcessingStore).accept(
        {
          id: new MediaProcessingSubmissionIdentifier().parse(uuidv7()),
          userId: user.id as UserId,
          target: { kind: ThemeMediaTarget.ASSET, resourceId: organization.id },
        },
        'load.png',
        media,
      );
    }
  }

  private async consumerModule() {
    const database = this.database;
    assert(database && this.files && this.jobs);
    const instance = await Test.createTestingModule({
      imports: [
        {
          module: ProcessingLoadResources,
          global: true,
          providers: [
            { provide: getDrizzleToken(), useValue: database },
            { provide: PgBoss, useValue: this.jobs },
          ],
          exports: [getDrizzleToken(), PgBoss],
        },
        FileStorageModule.register({
          provider: FileStorageProvider.FILESYSTEM,
          root: this.files.directory,
          timeoutMs: 30000,
        }),
        ImportProcessingModule.register({ maximumBytes: 1024 * 1024, maximumItems: 1000, concurrency: 1 }),
        MediaProcessingModule.register({ timeoutMs: 30000, concurrency: 1, memoryLimitMb: 512 }),
      ],
    }).compile();
    const storage = instance.get(FileStorage);
    const read = storage.read.bind(storage);
    const slowRead = this.slowRead.bind(this);
    storage.read = async function* (reference, options) {
      await slowRead(options?.signal);
      yield* read(reference, options);
    };
    return instance;
  }

  private async slowRead(signal?: AbortSignal) {
    if (!this.readDelayMs) return;
    this.readCount++;
    await delay(this.readDelayMs, undefined, { signal });
  }

  /** Delay only fixture input reads. The workers still read and validate the actual bytes. */
  async start(readDelayMs = 0): Promise<void> {
    this.readDelayMs = readDelayMs;
    assert(this.module);
    await this.module.init();
  }

  /** Overlap two sets of native handlers while publication waits on this fixture's workspace.
   * Neither the database transaction nor the slow storage touches gameplay or coordination rows. */
  async withProcessingPressure<T>(measure: () => Promise<T>) {
    const database = this.database;
    const organizationId = this.organizationId;
    assert(database && organizationId && this.readDelayMs > 0);
    const previousReads = this.readCount;
    const extra = await this.consumerModule();
    const started = Date.now();
    try {
      await extra.init();
      // Claims take the same workspace lock. Let processing reach the read barrier first.
      await vi.waitFor(() => assert(this.readCount > previousReads), { timeout: 5000 });
      const result = await database.transaction(async (transaction) => {
        await transaction
          .select({ id: organizations.id })
          .from(organizations)
          .where(eq(organizations.id, organizationId))
          .for('update');
        return measure();
      });
      return {
        result,
        readDelayMs: this.readDelayMs,
        delayedReads: this.readCount - previousReads,
        pressureMs: Date.now() - started,
      };
    } finally {
      // The surviving consumer must reconcile accepted submissions interrupted at scale-in.
      await extra.close();
    }
  }

  async backlog() {
    const jobs = this.jobs;
    assert(jobs);
    // Native bounded job reads prove runnable backlog at the time of each burst, not cached counters.
    const queues = [importQueue.name, MEDIA_PROCESSING_QUEUE];
    const pending = await Promise.all(queues.map((name) => jobs.findJobs(name, { queued: true, limit: 1 })));
    const workers = jobs.getWipData();
    return queues.map((name, index) => ({
      name,
      queued: pending[index].length > 0,
      active: workers.filter((worker) => worker.name === name).reduce((sum, worker) => sum + worker.count, 0),
      consumers: workers.filter((worker) => worker.name === name).length,
      observedAt: Date.now(),
    }));
  }

  async capacity() {
    const jobs = this.jobs;
    assert(jobs && this.database);
    const snapshots = await Promise.all(
      [importQueue.name, MEDIA_PROCESSING_QUEUE].map(async (name) => {
        const [snapshot] = await jobs.getQueueStats(name, { limit: 1 });
        if (!snapshot) return { name, observed: false };
        const { readyCount, activeCount, readyOldestSeconds, capturedOn } = snapshot;
        return { name, observed: true, readyCount, activeCount, readyOldestSeconds, capturedOn };
      }),
    );
    const {
      rows: [postgres],
    } = await this.database.execute(sql`
      SELECT count(*)::int AS connections, current_setting('max_connections')::int AS maximum
      FROM pg_stat_activity WHERE backend_type = 'client backend'
    `);
    return { snapshots, postgres, rssBytes: process.memoryUsage.rss(), observedAt: Date.now() };
  }

  async completed(): Promise<{ imports: number; media: number; failed: number }> {
    assert(this.database);
    const [[imports], [media], [failedImports], [failedMedia]] = await Promise.all([
      this.database
        .select({ value: count() })
        .from(importSubmissions)
        .where(eq(importSubmissions.status, ProcessingStatus.SUCCEEDED)),
      this.database
        .select({ value: count() })
        .from(mediaProcessingSubmissions)
        .where(eq(mediaProcessingSubmissions.status, ProcessingStatus.SUCCEEDED)),
      this.database
        .select({ value: count() })
        .from(importSubmissions)
        .where(eq(importSubmissions.status, ProcessingStatus.FAILED)),
      this.database
        .select({ value: count() })
        .from(mediaProcessingSubmissions)
        .where(eq(mediaProcessingSubmissions.status, ProcessingStatus.FAILED)),
    ]);
    return { imports: imports.value, media: media.value, failed: failedImports.value + failedMedia.value };
  }

  async close(): Promise<void> {
    try {
      await this.module?.close();
    } finally {
      try {
        await this.jobs?.stop();
      } finally {
        await this.files?.dispose();
      }
    }
  }
}
