import { readInstallationEpoch } from '@pleey/backend-database/runtime';
import { DrizzleSessionAccess } from '@pleey/backend-identity/persistence';
import { JobClientMode, type PgBoss } from '@pleey/backend-jobs/runtime';
import { createTestJobClient } from '@pleey/backend-jobs/testing';
import { PartySettingsPolicy } from '@pleey/domain/party';
import { v7 as uuidv7 } from 'uuid';
import { PartyReattachmentBatch } from '../../../application/lifecycle/services/party-reattachment-batch.js';
import { HostPartyCommandPolicy } from '../../../domain/host/services/host-party-command-policy.js';
import { HostPartyLifecyclePolicy } from '../../../domain/host/services/host-party-lifecycle-policy.js';
import type { FleetCapacity } from '../../../domain/lifecycle/entities/worker-instance.js';
import { PartyTransferPolicy } from '../../../domain/lifecycle/services/party-transfer-policy.js';
import { WorkerDrainPolicy } from '../../../domain/lifecycle/services/worker-drain-policy.js';
import { WorkerInstancePolicy } from '../../../domain/lifecycle/services/worker-instance-policy.js';
import { WorkerPressurePolicy } from '../../../domain/lifecycle/services/worker-pressure-policy.js';
import { PartyCommandPolicy } from '../../../domain/shared/services/party-command-policy.js';
import { PartyRecoveryPolicy } from '../../../domain/shared/services/party-recovery-policy.js';
import { DrizzleRecoverParty } from '../../../infrastructure/commands/drizzle-recover-party.js';
import { coordinationStartQueue } from '../../../infrastructure/lifecycle/coordination-start-queue.js';
import { DrizzlePartyReattachmentReadiness } from '../../../infrastructure/lifecycle/drizzle-party-reattachment-readiness.js';
import { DrizzlePartyRecoveryRequests } from '../../../infrastructure/lifecycle/drizzle-party-recovery-requests.js';
import { DrizzlePartyTransferPersistence } from '../../../infrastructure/lifecycle/drizzle-party-transfer-persistence.js';
import { DrizzleWorkerDrainPersistence } from '../../../infrastructure/lifecycle/drizzle-worker-drain-persistence.js';
import { DrizzleWorkerInstancePersistence } from '../../../infrastructure/lifecycle/drizzle-worker-instance-persistence.js';
import { DrizzleWorkerPressurePersistence } from '../../../infrastructure/lifecycle/drizzle-worker-pressure-persistence.js';
import { LifecycleRecordMapper } from '../../../infrastructure/lifecycle/lifecycle-record.mapper.js';
import { DrizzlePartyLockStore } from '../../../infrastructure/ownership/drizzle-party-lock-store.js';
import { PartyAnswerFixture } from '../party-answer.fixture.js';
import { WorkerLifecycleFixture } from '../worker-lifecycle.fixture.js';
import { NativePartyFixture } from './native-party.fixture.js';

export class NativeWorkerLifecycleFixture extends NativePartyFixture {
  installationId!: string;
  readonly factory = new WorkerLifecycleFixture();
  readonly mapper = new LifecycleRecordMapper();
  jobs!: PgBoss;
  workers!: DrizzleWorkerInstancePersistence;
  pressure!: DrizzleWorkerPressurePersistence;
  drains!: DrizzleWorkerDrainPersistence;
  transfers!: DrizzlePartyTransferPersistence;
  readiness!: DrizzlePartyReattachmentReadiness;
  recoveries!: DrizzlePartyRecoveryRequests;
  reconstruction!: DrizzleRecoverParty;

  override async open(url?: string) {
    await super.open(url, 6);
    this.installationId = await readInstallationEpoch(this.database);
    this.jobs = createTestJobClient(this.fixture.database, {
      mode: JobClientMode.MIGRATION,
      instanceName: 'worker-lifecycle-qualification',
    });
    await this.jobs.start();
    await this.jobs.createQueue(coordinationStartQueue.name, coordinationStartQueue.options);
    this.workers = new DrizzleWorkerInstancePersistence(this.database, new WorkerInstancePolicy(), this.mapper);
    this.pressure = new DrizzleWorkerPressurePersistence(
      this.database,
      this.jobs,
      new WorkerPressurePolicy(),
      this.mapper,
    );
    this.drains = new DrizzleWorkerDrainPersistence(
      this.database,
      this.jobs,
      new WorkerDrainPolicy(),
      this.mapper,
      60_000,
    );
    const policy = new PartyTransferPolicy(new HostPartyCommandPolicy(new HostPartyLifecyclePolicy()));
    this.transfers = new DrizzlePartyTransferPersistence(
      this.database,
      policy,
      this.mapper,
      new PartySettingsPolicy(),
      10000,
      1000,
    );
    this.recoveries = new DrizzlePartyRecoveryRequests(this.database, this.jobs, policy, this.mapper);
    this.readiness = new DrizzlePartyReattachmentReadiness(
      this.database,
      new PartyReattachmentBatch(new PartyCommandPolicy(), policy),
      new DrizzleSessionAccess(),
      this.mapper,
    );
    this.reconstruction = new DrizzleRecoverParty(this.database, new PartyRecoveryPolicy());
    return this;
  }

  async worker() {
    const identity = this.factory.worker({
      id: uuidv7(),
      installationId: this.installationId,
      platformReference: uuidv7(),
      processId: uuidv7(),
    });
    await this.workers.register(identity);
    return this.workers.route(identity.installationId, identity.id, 1, true);
  }

  async runningParty(workerInstanceId: string) {
    const { party, host } = await this.party();
    const participant = await this.participant(party.id);
    const stage = new PartyAnswerFixture().stage({ timeLimitSeconds: 60 });
    const [round] = await this.database
      .insert(roundExecutions)
      .values({
        partyId: party.id,
        stageId: stage.id,
        stagePosition: 0,
        state: PartyRoundState.OPEN,
        openedAt: new Date(Date.now() - 1000),
        closesAt: new Date(Date.now() + 60_000),
      })
      .returning();
    await this.database
      .update(parties)
      .set({
        status: DatabasePartyStatus.ACTIVE,
        phase: PartyRuntimePhase.STAGE,
        currentRoundExecutionId: round.id,
        playedContent: { version: 1, gameType: 'quiz', stages: [stage] },
      })
      .where(eq(parties.id, party.id));
    const leaseToken = uuidv7();
    const store = new DrizzlePartyLockStore(this.database, workerInstanceId, this.workers);
    const granted = await store.acquire(party.id, leaseToken, 60_000);
    if (!granted.acquired) throw new Error('EXPECTED_TEST_PARTY_OWNER');
    return {
      party,
      host,
      participant,
      round,
      store,
      authority: { partyId: party.id, workerInstanceId, leaseToken, generation: granted.fencingToken },
    };
  }

  inventory(source: string, destination: string): FleetCapacity {
    return this.factory.capacity({
      observedAtMs: Date.now(),
      workers: this.factory.capacity().workers.map((worker, index) => ({
        ...worker,
        workerInstanceId: index === 0 ? source : destination,
      })),
    });
  }

  override async close() {
    await this.jobs?.stop({ graceful: true, timeout: 5000 });
    await super.close();
  }
}

import { DatabasePartyStatus, parties, roundExecutions } from '@pleey/backend-database/schema';
import { PartyRoundState, PartyRuntimePhase } from '@pleey/domain/party';
import { eq } from 'drizzle-orm';
