import { randomInt } from 'node:crypto';
import { type DynamicModule, Logger, Module, type ModuleMetadata } from '@nestjs/common';
import { Locks, LocksModule, LocksStorage } from '@nestjs/locks';
import { type Database, getDrizzleToken, readInstallationEpoch } from '@pleey/backend-database/runtime';
import { QuizPlayableContentPolicy } from '@pleey/backend-games/domain';
import { lockGameForAuthoring } from '@pleey/backend-games/infrastructure';
import { DrizzlePlayableContentReader } from '@pleey/backend-games/persistence';
import { IdentityParticipationPolicy, IdentityTransferPolicy } from '@pleey/backend-identity/domain';
import {
  type NativeAuthentication,
  NativeAuthenticationProvider,
  NativePasswordService,
} from '@pleey/backend-identity/infrastructure';
import { DrizzleSessionAccess, IdentityParticipationTransaction } from '@pleey/backend-identity/persistence';
import { PgBoss } from '@pleey/backend-jobs/runtime';
import { MediaAccessIssuer } from '@pleey/backend-media/contracts';
import {
  AdvancePartyTransferUseCase,
  AttachPartyConnectionUseCase,
  PartyActivationCatalogProvider,
  PartyAdmissionBatch,
  PartyAnswerBatch,
  PartyReattachmentBatch,
  RefreshPartyProjectionUseCase,
  ReplacePartyPasswordUseCase,
} from '@pleey/backend-parties/application';
import {
  HostPartyCommandPolicy,
  HostPartyLifecyclePolicy,
  PartyAdmissionPolicy,
  PartyAnswerPolicy,
  PartyCommandPolicy,
  PartyExecutionPolicy,
  PartyIdentityMutationPolicy,
  PartyParticipationPolicy,
  PartyProjectionPolicy,
  PartyRecoveryPolicy,
  PartyTimerPolicy,
  PartyTransferPolicy,
  PartyVisibilityPolicy,
  PlayedContentPolicy,
  WorkerDrainPolicy,
  WorkerInstancePolicy,
  WorkerPressurePolicy,
} from '@pleey/backend-parties/domain';
import {
  DrizzlePartyActivationCatalog,
  DrizzlePartyAdmission,
  DrizzlePartyAnswerPersistence,
  DrizzlePartyCommandBoundary,
  DrizzlePartyExecutionLookup,
  DrizzlePartyExecutionRetirement,
  DrizzlePartyHostPersistence,
  DrizzlePartyIdentityMutations,
  DrizzlePartyLockStore,
  DrizzlePartyParticipationPersistence,
  DrizzlePartyPasswordPersistence,
  DrizzlePartyProjectionReader,
  DrizzlePartyPublication,
  DrizzlePartyReattachmentReadiness,
  DrizzlePartyRecoveryRequests,
  DrizzlePartyTimerPersistence,
  DrizzlePartyTransferPersistence,
  DrizzlePlayedContent,
  DrizzleRecoverParty,
  DrizzleWorkerInstancePersistence,
  LifecycleRecordMapper,
  NestPartyOwnership,
  QueuedPartyCommandLaneFactory,
} from '@pleey/backend-parties/infrastructure';
import { PartySettingsPolicy } from '@pleey/domain/party';
import { v7 as uuidv7 } from 'uuid';
import { RealtimeSessionAuthentication } from '../authentication/realtime-session-authentication.js';
import { SessionWebSocketTransport } from '../authentication/session-web-socket-transport.js';
import {
  type RealtimeRuntimeConfiguration,
  RealtimeRuntimeConfigurationProvider,
} from '../configuration/realtime-runtime-configuration.js';
import { NativePartyActivation } from '../infrastructure/native-party-activation.js';
import { NativePartyRuntimeConsumer } from '../infrastructure/native-party-runtime-consumer.js';
import {
  PartyRoomClassProvider,
  PartyRoomDependenciesProvider,
  RealtimeServer,
} from '../infrastructure/realtime-server.js';
import { DistributedRealtime } from '../lifecycle/distributed-realtime.js';
import { NativePartyTransferExecution } from '../lifecycle/native-party-transfer-execution.js';
import { RealtimeCapacityMetrics } from '../lifecycle/realtime-capacity-metrics.js';
import { RealtimeControlServer } from '../lifecycle/realtime-control-server.js';
import { RealtimePreparationWorker } from '../lifecycle/realtime-preparation-worker.js';
import { NativePartyPublication } from '../publication/native-party-publication.js';
import type { PartyRoomDependencies } from '../rooms/party-room-dependencies.js';
import { PartyStateProjector } from '../state/party-state-projector.js';

import { createPartyRoomClass } from './create-party-room-class.js';

const WorkerInstanceProvider = Symbol('RealtimeWorkerInstance');

@Module({})
export class RealtimeRuntimeModule {
  static register(configuration: RealtimeRuntimeConfiguration, imports: ModuleMetadata['imports'] = []): DynamicModule {
    for (const [key, value] of Object.entries(configuration)) {
      if (typeof value === 'number' && (!Number.isSafeInteger(value) || value < (key === 'port' ? 0 : 1))) {
        throw new Error('INVALID_REALTIME_CONFIGURATION');
      }
    }
    if (Buffer.byteLength(configuration.commandFingerprintSecret, 'utf8') < 32)
      throw new Error('INVALID_REALTIME_CONFIGURATION');
    if (
      configuration.port > 65535 ||
      configuration.origins.length === 0 ||
      configuration.lockStoreTimeoutMs >= configuration.leaseDurationMs
    )
      throw new Error('INVALID_REALTIME_CONFIGURATION');
    const distributedConfiguration = configuration.distributed;
    return {
      module: RealtimeRuntimeModule,
      imports: [
        ...imports,
        LocksModule.forRoot({
          ttl: configuration.leaseDurationMs,
          storeTimeout: configuration.lockStoreTimeoutMs,
          isGlobal: false,
        }),
      ],
      providers: [
        NativePartyRuntimeConsumer,
        WorkerInstancePolicy,
        WorkerPressurePolicy,
        PartyExecutionPolicy,
        LifecycleRecordMapper,
        DrizzleWorkerInstancePersistence,
        DrizzlePartyExecutionLookup,
        {
          provide: DrizzlePartyTransferPersistence,
          inject: [getDrizzleToken(), LifecycleRecordMapper],
          useFactory: (database: Database, mapper: LifecycleRecordMapper) =>
            new DrizzlePartyTransferPersistence(
              database,
              new PartyTransferPolicy(new HostPartyCommandPolicy(new HostPartyLifecyclePolicy())),
              mapper,
              new PartySettingsPolicy(),
              configuration.distributed?.reservationMs ?? 10000,
              configuration.distributed?.reattachmentMs ?? 1500,
            ),
        },
        {
          provide: DrizzlePartyRecoveryRequests,
          inject: [getDrizzleToken(), PgBoss, LifecycleRecordMapper],
          useFactory: (database: Database, jobs: PgBoss, mapper: LifecycleRecordMapper) =>
            new DrizzlePartyRecoveryRequests(
              database,
              jobs,
              new PartyTransferPolicy(new HostPartyCommandPolicy(new HostPartyLifecyclePolicy())),
              mapper,
            ),
        },
        {
          provide: DrizzlePartyExecutionRetirement,
          inject: [getDrizzleToken(), LifecycleRecordMapper],
          useFactory: (database: Database, mapper: LifecycleRecordMapper) =>
            new DrizzlePartyExecutionRetirement(database, new WorkerDrainPolicy(), mapper),
        },
        ...(distributedConfiguration
          ? [
              {
                provide: DistributedRealtime,
                inject: [
                  getDrizzleToken(),
                  WorkerInstanceProvider,
                  DrizzleWorkerInstancePersistence,
                  DrizzlePartyTransferPersistence,
                  DrizzlePartyExecutionLookup,
                  DrizzlePartyRecoveryRequests,
                  DrizzlePartyExecutionRetirement,
                  WorkerInstancePolicy,
                  WorkerPressurePolicy,
                ],
                useFactory: async (
                  database: Database,
                  id: string,
                  workers: DrizzleWorkerInstancePersistence,
                  transfers: DrizzlePartyTransferPersistence,
                  executions: DrizzlePartyExecutionLookup,
                  recovery: DrizzlePartyRecoveryRequests,
                  retirement: DrizzlePartyExecutionRetirement,
                  policy: WorkerInstancePolicy,
                  pressure: WorkerPressurePolicy,
                ) =>
                  new DistributedRealtime(
                    id,
                    await readInstallationEpoch(database),
                    distributedConfiguration,
                    workers,
                    transfers,
                    new DrizzlePartyReattachmentReadiness(
                      database,
                      new PartyReattachmentBatch(
                        new PartyCommandPolicy(),
                        new PartyTransferPolicy(new HostPartyCommandPolicy(new HostPartyLifecyclePolicy())),
                      ),
                      new DrizzleSessionAccess(),
                      new LifecycleRecordMapper(),
                    ),
                    executions,
                    recovery,
                    retirement,
                    policy,
                    pressure,
                  ),
              },
              {
                provide: RealtimeCapacityMetrics,
                inject: [DistributedRealtime],
                useFactory: (distributed: DistributedRealtime) => new RealtimeCapacityMetrics(distributed),
              },
              {
                provide: AdvancePartyTransferUseCase,
                inject: [DistributedRealtime, DrizzlePartyTransferPersistence],
                useFactory: (distributed: DistributedRealtime, transfers: DrizzlePartyTransferPersistence) =>
                  new AdvancePartyTransferUseCase(transfers, new NativePartyTransferExecution(distributed)),
              },
              {
                provide: RealtimePreparationWorker,
                inject: [DistributedRealtime, AdvancePartyTransferUseCase],
                useFactory: (distributed: DistributedRealtime, advance: AdvancePartyTransferUseCase) =>
                  new RealtimePreparationWorker(distributed, advance),
              },
              {
                provide: RealtimeControlServer,
                inject: [DistributedRealtime, RealtimePreparationWorker, NativePartyRuntimeConsumer],
                useFactory: (
                  distributed: DistributedRealtime,
                  preparation: RealtimePreparationWorker,
                  consumer: NativePartyRuntimeConsumer,
                ) => new RealtimeControlServer(distributed, preparation, consumer),
              },
            ]
          : []),
        {
          provide: NativePartyActivation,
          inject: [{ token: DistributedRealtime, optional: true }],
          useFactory: (distributed?: DistributedRealtime) => new NativePartyActivation(distributed),
        },
        { provide: RealtimeRuntimeConfigurationProvider, useValue: configuration },
        { provide: WorkerInstanceProvider, useFactory: () => uuidv7() },
        {
          provide: DrizzlePartyLockStore,
          inject: [getDrizzleToken(), WorkerInstanceProvider, LocksStorage, DrizzleWorkerInstancePersistence],
          useFactory: (
            database: Database,
            workerId: string,
            storage: LocksStorage,
            workers: DrizzleWorkerInstancePersistence,
          ) => {
            const store = new DrizzlePartyLockStore(
              database,
              workerId,
              configuration.distributed ? workers : undefined,
            );
            storage.registerSource(store);
            return store;
          },
        },
        {
          provide: PartyActivationCatalogProvider,
          inject: [getDrizzleToken()],
          useFactory: (database: Database) => new DrizzlePartyActivationCatalog(database),
        },
        {
          provide: PartyRoomDependenciesProvider,
          inject: [
            getDrizzleToken(),
            NativeAuthenticationProvider,
            WorkerInstanceProvider,
            NativePartyActivation,
            Locks,
            DrizzlePartyLockStore,
            LifecycleRecordMapper,
            { token: MediaAccessIssuer, optional: true },
            { token: DistributedRealtime, optional: true },
          ],
          useFactory: (
            database: Database,
            authentication: NativeAuthentication,
            workerId: string,
            activation: NativePartyActivation,
            locks: Locks,
            _store: DrizzlePartyLockStore,
            lifecycleMapper: LifecycleRecordMapper,
            media: MediaAccessIssuer | undefined,
            distributed: DistributedRealtime | undefined,
          ): PartyRoomDependencies => {
            const sessions = new RealtimeSessionAuthentication(
              authentication.api,
              database,
              configuration.commandFingerprintSecret,
            );
            const settings = new PartySettingsPolicy();
            const passwords = new NativePasswordService();
            const lifecycle = new HostPartyLifecyclePolicy();
            const reader = new DrizzlePartyProjectionReader(
              database,
              settings,
              new DrizzlePlayableContentReader(new QuizPlayableContentPolicy()),
            );
            const timerPolicy = new PartyTimerPolicy();
            const timers = new DrizzlePartyTimerPersistence(database, timerPolicy);
            const logger = new Logger('PartyRoom');
            return {
              distributed,
              activation,
              media: configuration.mediaEnabled === false ? null : (media ?? null),
              sessions,
              transport: new SessionWebSocketTransport(sessions, configuration.origins),
              origins: configuration.origins,
              patchIntervalMs: configuration.patchIntervalMs,
              reconnectionSeconds: configuration.reconnectionSeconds,
              maxConnectionsPerParty: configuration.maxConnectionsPerParty,
              maxMessagesPerSecond: configuration.maxMessagesPerSecond,
              ownership: new NestPartyOwnership(locks, workerId, configuration.leaseDurationMs),
              lanes: new QueuedPartyCommandLaneFactory(configuration.maximumPendingCommands),
              attachment: new AttachPartyConnectionUseCase(
                new DrizzlePartyAdmission(
                  database,
                  new PartyAdmissionPolicy(),
                  new PartyAdmissionBatch(
                    new PartyAdmissionPolicy(),
                    settings,
                    new PartyTransferPolicy(new HostPartyCommandPolicy(lifecycle)),
                  ),
                  new DrizzleSessionAccess(),
                  lifecycleMapper,
                ),
                passwords,
              ),
              passwords: new ReplacePartyPasswordUseCase(
                passwords,
                new DrizzlePartyPasswordPersistence(
                  new DrizzlePartyCommandBoundary(database, new PartyCommandPolicy(), new DrizzleSessionAccess()),
                  new PartyCommandPolicy(),
                ),
              ),
              answers: new DrizzlePartyAnswerPersistence(
                database,
                new PartyAnswerBatch(new PartyAnswerPolicy(), new PartyCommandPolicy()),
                new DrizzleSessionAccess(),
              ),
              host: new DrizzlePartyHostPersistence(
                new DrizzlePartyCommandBoundary(database, new PartyCommandPolicy(), new DrizzleSessionAccess()),
                new HostPartyCommandPolicy(lifecycle),
                new DrizzlePlayedContent(
                  lockGameForAuthoring,
                  new PlayedContentPolicy(randomInt),
                  new DrizzlePlayableContentReader(new QuizPlayableContentPolicy()),
                ),
                settings,
              ),
              participation: new DrizzlePartyParticipationPersistence(
                new DrizzlePartyCommandBoundary(database, new PartyCommandPolicy(), new DrizzleSessionAccess()),
                new PartyParticipationPolicy(),
              ),
              timers,
              timerPolicy,
              identities: new DrizzlePartyIdentityMutations(
                database,
                new PartyIdentityMutationPolicy(),
                new IdentityParticipationTransaction(new IdentityParticipationPolicy(new IdentityTransferPolicy())),
              ),
              recovery: new DrizzleRecoverParty(database, new PartyRecoveryPolicy()),
              reader,
              refresh: new RefreshPartyProjectionUseCase(reader, timers, timerPolicy),
              publication: new NativePartyPublication(
                new DrizzlePartyPublication(database, new PartyCommandPolicy(), new DrizzleSessionAccess()),
              ),
              projector: new PartyStateProjector(new PartyProjectionPolicy(lifecycle, new PartyVisibilityPolicy())),
              reportFailure: () => logger.error('PARTY_RUNTIME_FAILED'),
              reportMediaUnavailable: () => logger.warn('PARTY_MEDIA_UNAVAILABLE'),
            };
          },
        },
        { provide: PartyRoomClassProvider, inject: [PartyRoomDependenciesProvider], useFactory: createPartyRoomClass },
        RealtimeServer,
      ],
      exports: [RealtimeServer],
    };
  }
}
