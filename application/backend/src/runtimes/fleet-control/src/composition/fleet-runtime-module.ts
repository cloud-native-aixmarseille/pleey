import { KubeConfig } from '@kubernetes/client-node';
import { type DynamicModule, Module } from '@nestjs/common';
import { type Database, getDrizzleToken, readInstallationEpoch } from '@pleey/backend-database/runtime';
import { PgBoss } from '@pleey/backend-jobs/runtime';
import {
  BeginWorkerDrainUseCase,
  CancelWorkerDrainUseCase,
  FleetObservation,
  InspectWorkerLifecycleUseCase,
  PartyLifecycleReconciliation,
  PartyRecoveryRequests,
  PartySourceControl,
  PartyTransferPersistence,
  ReconcilePartyLifecycleUseCase,
  ReconcilePartyTransferUseCase,
  ReconcileWorkerDrainUseCase,
  ReconcileWorkerFleetUseCase,
  RelieveWorkerPressureUseCase,
  WorkerDrainPersistence,
  WorkerInstancePersistence,
  WorkerLifecycleControl,
  WorkerLifecycleInspection,
  WorkerPlatform,
  WorkerPressurePersistence,
} from '@pleey/backend-parties/application';
import {
  HostPartyCommandPolicy,
  HostPartyLifecyclePolicy,
  PartyTransferPolicy,
  WorkerDrainPolicy,
  WorkerInstancePolicy,
  WorkerPressurePolicy,
} from '@pleey/backend-parties/domain';
import {
  DrizzlePartyLifecycleReconciliation,
  DrizzlePartyRecoveryRequests,
  DrizzlePartyTransferPersistence,
  DrizzleWorkerDrainPersistence,
  DrizzleWorkerInstancePersistence,
  DrizzleWorkerLifecycleInspection,
  DrizzleWorkerPressurePersistence,
  LifecycleRecordMapper,
} from '@pleey/backend-parties/infrastructure';
import { PartySettingsPolicy } from '@pleey/domain/party';
import {
  FleetPlatformKind,
  type FleetRuntimeConfiguration,
  FleetRuntimeConfigurationProvider,
} from '../configuration/index.js';
import { FleetReconciliationRunner } from '../infrastructure/fleet-reconciliation-runner.js';
import { ComposeFleetPlatform } from '../infrastructure/platform/compose-fleet-platform.js';
import { KubernetesFleetPlatform } from '../infrastructure/platform/kubernetes-fleet-platform.js';
import { NativeFleetPlatform } from '../infrastructure/platform/native-fleet-platform.js';
import { NativeWorkerAccess } from '../infrastructure/platform/native-worker-access.js';
import { PlatformFleetObservation } from '../infrastructure/platform/platform-fleet-observation.js';
import { PlatformPartySourceControl } from '../infrastructure/platform/platform-party-source-control.js';
import { PlatformWorkerAdapter } from '../infrastructure/platform/platform-worker-adapter.js';
import { PlatformWorkerControl } from '../infrastructure/platform/platform-worker-control.js';
import { WorkerControlCodec } from '../infrastructure/platform/worker-control-codec.js';
import { FileWorkerRoutes } from '../infrastructure/routing/file-worker-routes.js';
import { TemporalReconciliationSchedule } from '../infrastructure/temporal-reconciliation-schedule.js';
import { FleetAuthenticationGuard } from '../presentation/fleet-authentication-guard.js';
import { FleetLifecycleController } from '../presentation/fleet-lifecycle-controller.js';

@Module({})
export class FleetRuntimeModule {
  static register(configuration: FleetRuntimeConfiguration): DynamicModule {
    return {
      module: FleetRuntimeModule,
      controllers: [FleetLifecycleController],
      providers: [
        WorkerInstancePolicy,
        WorkerPressurePolicy,
        WorkerDrainPolicy,
        LifecycleRecordMapper,
        DrizzleWorkerInstancePersistence,
        DrizzleWorkerLifecycleInspection,
        { provide: WorkerInstancePersistence, useExisting: DrizzleWorkerInstancePersistence },
        { provide: WorkerLifecycleInspection, useExisting: DrizzleWorkerLifecycleInspection },
        {
          provide: PartyTransferPolicy,
          useFactory: () => new PartyTransferPolicy(new HostPartyCommandPolicy(new HostPartyLifecyclePolicy())),
        },
        {
          provide: WorkerDrainPersistence,
          inject: [getDrizzleToken(), PgBoss, WorkerDrainPolicy, LifecycleRecordMapper],
          useFactory: (database: Database, jobs: PgBoss, policy: WorkerDrainPolicy, mapper: LifecycleRecordMapper) =>
            new DrizzleWorkerDrainPersistence(database, jobs, policy, mapper, 10000),
        },
        {
          provide: PartyTransferPersistence,
          inject: [getDrizzleToken(), PartyTransferPolicy, LifecycleRecordMapper],
          useFactory: (database: Database, policy: PartyTransferPolicy, mapper: LifecycleRecordMapper) =>
            new DrizzlePartyTransferPersistence(database, policy, mapper, new PartySettingsPolicy(), 10000, 1500),
        },
        {
          provide: PartyRecoveryRequests,
          inject: [getDrizzleToken(), PgBoss, PartyTransferPolicy, LifecycleRecordMapper],
          useFactory: (database: Database, jobs: PgBoss, policy: PartyTransferPolicy, mapper: LifecycleRecordMapper) =>
            new DrizzlePartyRecoveryRequests(database, jobs, policy, mapper),
        },
        {
          provide: PartyLifecycleReconciliation,
          inject: [getDrizzleToken(), PgBoss],
          useFactory: (database: Database, jobs: PgBoss) => new DrizzlePartyLifecycleReconciliation(database, jobs),
        },
        {
          provide: NativeFleetPlatform,
          useFactory: () => {
            const platform = configuration.platform;
            if (platform.kind === FleetPlatformKind.COMPOSE) {
              const configured = { ...configuration, platform };
              return new ComposeFleetPlatform(configured, new FileWorkerRoutes(configured));
            }
            const credentials = new KubeConfig();
            credentials.loadFromCluster();
            return new KubernetesFleetPlatform({ ...configuration, platform }, credentials);
          },
        },
        {
          provide: NativeWorkerAccess,
          inject: [NativeFleetPlatform],
          useFactory: (platform: NativeFleetPlatform) =>
            new NativeWorkerAccess(platform, new WorkerControlCodec(), configuration),
        },
        {
          provide: WorkerPlatform,
          inject: [NativeWorkerAccess],
          useFactory: (access: NativeWorkerAccess) => new PlatformWorkerAdapter(access),
        },
        {
          provide: FleetObservation,
          inject: [NativeWorkerAccess, WorkerInstancePersistence],
          useFactory: (access: NativeWorkerAccess, workers: WorkerInstancePersistence) =>
            new PlatformFleetObservation(access, workers),
        },
        {
          provide: WorkerLifecycleControl,
          inject: [NativeWorkerAccess, WorkerInstancePersistence],
          useFactory: (access: NativeWorkerAccess, workers: WorkerInstancePersistence) =>
            new PlatformWorkerControl(access, workers),
        },
        {
          provide: PartySourceControl,
          inject: [NativeWorkerAccess, WorkerInstancePersistence],
          useFactory: (access: NativeWorkerAccess, workers: WorkerInstancePersistence) =>
            new PlatformPartySourceControl(access, workers),
        },
        BeginWorkerDrainUseCase,
        CancelWorkerDrainUseCase,
        InspectWorkerLifecycleUseCase,
        ReconcileWorkerDrainUseCase,
        ReconcileWorkerFleetUseCase,
        RelieveWorkerPressureUseCase,
        {
          provide: WorkerPressurePersistence,
          inject: [getDrizzleToken(), PgBoss, WorkerPressurePolicy, LifecycleRecordMapper],
          useFactory: (database: Database, jobs: PgBoss, policy: WorkerPressurePolicy, mapper: LifecycleRecordMapper) =>
            new DrizzleWorkerPressurePersistence(database, jobs, policy, mapper),
        },
        ReconcilePartyTransferUseCase,
        ReconcilePartyLifecycleUseCase,
        { provide: FleetRuntimeConfigurationProvider, useValue: configuration },
        FleetAuthenticationGuard,
        {
          provide: FleetReconciliationRunner,
          inject: [getDrizzleToken(), ReconcileWorkerFleetUseCase, ReconcilePartyLifecycleUseCase, NativeFleetPlatform],
          useFactory: async (
            database: Database,
            fleet: ReconcileWorkerFleetUseCase,
            parties: ReconcilePartyLifecycleUseCase,
            platform: NativeFleetPlatform,
          ) =>
            new FleetReconciliationRunner(
              await readInstallationEpoch(database),
              fleet,
              parties,
              platform,
              new TemporalReconciliationSchedule(configuration.connection, configuration.reconcileIntervalMs),
            ),
        },
      ],
      exports: [FleetReconciliationRunner],
    };
  }
}
