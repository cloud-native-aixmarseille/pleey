import { dirname } from 'node:path';
import { type DynamicModule, Module, type ModuleMetadata } from '@nestjs/common';
import { type Database, getDrizzleToken } from '@pleey/backend-database/runtime';
import {
  FILE_STAGING_CLEANUP_QUEUE,
  FileStorageModule,
  type FileStorageSettings,
} from '@pleey/backend-file-storage/infrastructure';
import { IMPORT_FAILURE_QUEUE, IMPORT_MAINTENANCE_QUEUE, IMPORT_QUEUE } from '@pleey/backend-games/infrastructure';
import { DrizzleQuestionMediaReferences } from '@pleey/backend-games/persistence';
import {
  type AnonymousParticipationExpiry,
  AnonymousParticipationExpiryProvider,
  type GuestRetirement,
  GuestRetirementProvider,
  type IdentityTransferStore,
  IdentityTransferStoreProvider,
  MaintainIdentitiesUseCase,
  type ParticipationIdentityTransfer,
  ParticipationIdentityTransferProvider,
  type PasswordResetDelivery,
  PasswordResetDeliveryProvider,
  ProcessIdentityTransferUseCase,
  RetireGuestUseCase,
  SendPasswordResetUseCase,
} from '@pleey/backend-identity/application';
import { AccountRecoveryPolicy, GuestRetirementPolicy, IdentityTransferPolicy } from '@pleey/backend-identity/domain';
import {
  DrizzleGuestRetirement,
  DrizzleIdentityTransferStore,
  DrizzlePasswordResetDelivery,
  GUEST_RETIREMENT_QUEUE,
  IDENTITY_MAINTENANCE_QUEUE,
  IDENTITY_TRANSFER_QUEUE,
  PASSWORD_RESET_DELIVERY_QUEUE,
} from '@pleey/backend-identity/infrastructure';
import { DrizzleIdentityWorkRetention } from '@pleey/backend-identity/persistence';
import { DATABASE_MAINTENANCE_QUEUE, PgBoss } from '@pleey/backend-jobs/runtime';
import { CleanupMediaAssetsUseCase, MediaAssetMaintenance } from '@pleey/backend-media/application';
import {
  DrizzleMediaAssetMaintenance,
  MEDIA_CLEANUP_QUEUE,
  MEDIA_PROCESSING_FAILURE_QUEUE,
  MEDIA_PROCESSING_MAINTENANCE_QUEUE,
  MEDIA_PROCESSING_QUEUE,
  type MediaProcessingConfig,
} from '@pleey/backend-media/infrastructure';
import { MediaAssetReferences } from '@pleey/backend-media/persistence';
import { PartyReceiptRetentionProvider, PurgePartyReceiptsUseCase } from '@pleey/backend-parties/application';
import { PartyIdentityMutationPolicy } from '@pleey/backend-parties/domain';
import {
  COORDINATION_START_QUEUE,
  DrizzlePartyReceiptRetention,
  PgBossPartyIdentityDelivery,
} from '@pleey/backend-parties/infrastructure';
import { DrizzleGuestParticipationRetirement, DrizzlePartyMediaReferences } from '@pleey/backend-parties/persistence';
import { DrizzleThemeMediaReferences } from '@pleey/backend-themes/persistence';
import { I18nModule } from 'nestjs-i18n';
import type { CoordinationRelayConfiguration } from '../infrastructure/coordination/temporal-start-delivery.js';
import { DatabaseMaintenanceConsumer } from '../infrastructure/jobs/database-maintenance-consumer.js';
import { FileStagingCleanupConsumer } from '../infrastructure/jobs/file-staging-cleanup-consumer.js';
import { IdentityMaintenanceConsumer } from '../infrastructure/jobs/identity-maintenance-consumer.js';
import { MediaCleanupConsumer } from '../infrastructure/jobs/media-cleanup-consumer.js';
import { MailConcurrencyProvider, PasswordResetConsumer } from '../infrastructure/jobs/password-reset-consumer.js';
import { WorkerDemandMetrics, type WorkerPoolIdentity } from '../infrastructure/jobs/worker-demand-metrics.js';
import type { WorkerMailConfiguration } from '../worker-mail-configuration.js';
import { WorkerQueue } from '../worker-queues.js';
import { CoordinationRelayModule } from './coordination-relay-module.js';
import { ImportProcessingModule, type ImportWorkerConfiguration } from './import-processing-module.js';
import { MediaProcessingModule } from './media-processing-module.js';
import { RecoveryMailModule } from './recovery-mail-module.js';

export interface WorkerRuntimeConfiguration {
  readonly autoscaling?: WorkerPoolIdentity;
  readonly coordination?: CoordinationRelayConfiguration | null;
  readonly queues?: readonly WorkerQueue[];
  readonly mediaCleanup?: boolean;
  readonly mediaProcessing?: MediaProcessingConfig | null;
  readonly fileStorage?: FileStorageSettings | null;
  readonly imports?: ImportWorkerConfiguration | null;
  readonly email: WorkerMailConfiguration | null;
  readonly mailConcurrency: number;
}

/** Count only queues polled by this pool. Some consumers also enqueue work for other runtimes. */
export function workerConsumerQueues(configuration: WorkerRuntimeConfiguration): string[] {
  const maintenance = configuration.queues?.includes(WorkerQueue.MAINTENANCE) ?? true;
  return [
    ...(maintenance
      ? [DATABASE_MAINTENANCE_QUEUE, GUEST_RETIREMENT_QUEUE, IDENTITY_MAINTENANCE_QUEUE, IDENTITY_TRANSFER_QUEUE]
      : []),
    ...(maintenance && configuration.fileStorage ? [FILE_STAGING_CLEANUP_QUEUE] : []),
    ...(maintenance && (configuration.mediaCleanup ?? Boolean(configuration.mediaProcessing))
      ? [MEDIA_CLEANUP_QUEUE]
      : []),
    ...(configuration.email ? [PASSWORD_RESET_DELIVERY_QUEUE] : []),
    ...(configuration.coordination ? [COORDINATION_START_QUEUE] : []),
    ...(configuration.imports ? [IMPORT_QUEUE, IMPORT_FAILURE_QUEUE, IMPORT_MAINTENANCE_QUEUE] : []),
    ...(configuration.mediaProcessing
      ? [MEDIA_PROCESSING_QUEUE, MEDIA_PROCESSING_FAILURE_QUEUE, MEDIA_PROCESSING_MAINTENANCE_QUEUE]
      : []),
  ];
}

@Module({})
export class WorkerRuntimeModule {
  static register(
    configuration: WorkerRuntimeConfiguration,
    imports: ModuleMetadata['imports'] = [],
    options: { sharedHttpTranslations: boolean } = { sharedHttpTranslations: false },
  ): DynamicModule {
    const maintenance = configuration.queues?.includes(WorkerQueue.MAINTENANCE) ?? true;
    const identity = configuration.autoscaling;
    if (!Number.isInteger(configuration.mailConcurrency) || configuration.mailConcurrency < 1) {
      throw new Error('MAIL_CONCURRENCY_MUST_BE_POSITIVE');
    }
    return {
      module: WorkerRuntimeModule,
      imports: [
        ...imports,
        ...(configuration.coordination ? [CoordinationRelayModule.register(configuration.coordination)] : []),
        FileStorageModule.register(configuration.fileStorage ?? null),
        ...(configuration.mediaProcessing ? [MediaProcessingModule.register(configuration.mediaProcessing)] : []),
        ...(configuration.imports ? [ImportProcessingModule.register(configuration.imports)] : []),
        ...(configuration.email
          ? [
              ...(!options.sharedHttpTranslations
                ? [
                    I18nModule.forRoot({
                      fallbackLanguage: 'en',
                      logging: false,
                      loaderOptions: {
                        path: dirname(dirname(require.resolve('@pleey/backend-identity/i18n/en/auth.json'))),
                        watch: false,
                      },
                    }),
                  ]
                : []),
              RecoveryMailModule.register(configuration.email),
            ]
          : []),
      ],
      providers: [
        ...(identity
          ? [
              {
                provide: WorkerDemandMetrics,
                inject: [PgBoss],
                useFactory: (jobs: PgBoss) =>
                  new WorkerDemandMetrics(jobs, workerConsumerQueues(configuration), identity),
              },
            ]
          : []),
        {
          provide: PasswordResetDeliveryProvider,
          inject: [getDrizzleToken(), PgBoss],
          useFactory: (database: Database, jobs: PgBoss) =>
            new DrizzlePasswordResetDelivery(database, jobs, new AccountRecoveryPolicy()),
        },
        ...(maintenance
          ? [
              {
                provide: PgBossPartyIdentityDelivery,
                inject: [PgBoss],
                useFactory: (jobs: PgBoss) => new PgBossPartyIdentityDelivery(jobs),
              },
              {
                provide: AnonymousParticipationExpiryProvider,
                inject: [PgBossPartyIdentityDelivery],
                useFactory: (delivery: PgBossPartyIdentityDelivery): AnonymousParticipationExpiry => ({
                  execute: (operation, signal) => delivery.expire(operation, signal),
                }),
              },
              {
                provide: ParticipationIdentityTransferProvider,
                inject: [PgBossPartyIdentityDelivery],
                useFactory: (delivery: PgBossPartyIdentityDelivery): ParticipationIdentityTransfer => ({
                  execute: (operation, signal) => delivery.transfer(operation, signal),
                }),
              },
              {
                provide: IdentityTransferStoreProvider,
                inject: [getDrizzleToken(), PgBoss],
                useFactory: (database: Database, jobs: PgBoss) =>
                  new DrizzleIdentityTransferStore(database, jobs, new IdentityTransferPolicy()),
              },
              {
                provide: GuestRetirementProvider,
                inject: [getDrizzleToken(), PgBoss],
                useFactory: (database: Database, jobs: PgBoss) =>
                  new DrizzleGuestRetirement(
                    database,
                    jobs,
                    new GuestRetirementPolicy(),
                    new DrizzleGuestParticipationRetirement(new PartyIdentityMutationPolicy()),
                  ),
              },
              {
                provide: RetireGuestUseCase,
                inject: [GuestRetirementProvider, AnonymousParticipationExpiryProvider],
                useFactory: (retirement: GuestRetirement, expiry: AnonymousParticipationExpiry) =>
                  new RetireGuestUseCase(retirement, expiry),
              },
              {
                provide: ProcessIdentityTransferUseCase,
                inject: [IdentityTransferStoreProvider, ParticipationIdentityTransferProvider],
                useFactory: (transfers: IdentityTransferStore, participants: ParticipationIdentityTransfer) =>
                  new ProcessIdentityTransferUseCase(transfers, participants),
              },
              {
                provide: MaintainIdentitiesUseCase,
                inject: [IdentityTransferStoreProvider, GuestRetirementProvider, PasswordResetDeliveryProvider],
                useFactory: (
                  transfers: IdentityTransferStore,
                  retirement: GuestRetirement,
                  recovery: PasswordResetDelivery,
                ) => new MaintainIdentitiesUseCase(transfers, retirement, recovery),
              },
              DrizzleIdentityWorkRetention,
              DrizzlePartyReceiptRetention,
              { provide: PartyReceiptRetentionProvider, useExisting: DrizzlePartyReceiptRetention },
              PurgePartyReceiptsUseCase,
              IdentityMaintenanceConsumer,
              DatabaseMaintenanceConsumer,
              ...(configuration.fileStorage ? [FileStagingCleanupConsumer] : []),
              ...((configuration.mediaCleanup ?? Boolean(configuration.mediaProcessing))
                ? [
                    DrizzleQuestionMediaReferences,
                    DrizzleThemeMediaReferences,
                    DrizzlePartyMediaReferences,
                    {
                      provide: MediaAssetReferences,
                      inject: [
                        DrizzleQuestionMediaReferences,
                        DrizzleThemeMediaReferences,
                        DrizzlePartyMediaReferences,
                      ],
                      useFactory: (
                        questions: DrizzleQuestionMediaReferences,
                        themes: DrizzleThemeMediaReferences,
                        parties: DrizzlePartyMediaReferences,
                      ) => new MediaAssetReferences([questions, themes, parties]),
                    },
                    DrizzleMediaAssetMaintenance,
                    { provide: MediaAssetMaintenance, useExisting: DrizzleMediaAssetMaintenance },
                    CleanupMediaAssetsUseCase,
                    MediaCleanupConsumer,
                  ]
                : []),
            ]
          : []),
        ...(configuration.email
          ? [
              { provide: MailConcurrencyProvider, useValue: configuration.mailConcurrency },
              SendPasswordResetUseCase,
              PasswordResetConsumer,
            ]
          : []),
      ],
    };
  }
}
