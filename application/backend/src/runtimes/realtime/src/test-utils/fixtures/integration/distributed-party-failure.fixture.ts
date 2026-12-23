import assert from 'node:assert/strict';
import type { Room } from '@colyseus/sdk';
import { parties, partyTransfers } from '@pleey/backend-database/schema';
import { identityJobQueues } from '@pleey/backend-identity/infrastructure';
import { partyRuntimeQueue } from '@pleey/backend-parties/infrastructure';
import { CoordinationOperationKind } from '@pleey/backend-parties/lifecycle';
import { NativeWorkerLifecycleFixture } from '@pleey/backend-parties/testing';
import {
  DEFAULT_PARTY_SETTINGS,
  PARTY_PROTOCOL_VERSION,
  PartyCommandKind,
  PartyConnectionIntent,
  PartyHostAction,
  PartyRoundState,
} from '@pleey/domain/party';
import { eq, sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import type { PartyRoomState } from '../../../state/party-room-state.js';
import { waitForPartyState } from './authoritative-party.fixture.js';
import { DistributedRealtimeProcess } from './distributed-realtime-process.js';

/** Real process failures; callers control activity boundaries, never synthesize ownership or expiry. */
export class DistributedPartyFailureFixture {
  readonly database = new NativeWorkerLifecycleFixture();
  readonly source = new DistributedRealtimeProcess();
  readonly destination = new DistributedRealtimeProcess();
  readonly processes = [this.source, this.destination];
  readonly rooms: Room<unknown, PartyRoomState>[] = [];
  private databaseUrl!: string;

  constructor(
    private readonly valkeyUrl: string,
    private readonly temporalAddress: string,
  ) {}

  async start(process = new DistributedRealtimeProcess()) {
    if (!this.processes.includes(process)) this.processes.push(process);
    await process.start(this.databaseUrl, this.valkeyUrl, this.temporalAddress, {
      leaseDurationMs: 3000,
      transferReservationMs: 3000,
      reattachmentMs: 100,
    });
    return process;
  }

  async open(serverUrl: string) {
    await this.database.open(serverUrl);
    for (const queue of [...identityJobQueues, partyRuntimeQueue])
      await this.database.jobs.createQueue(queue.name, queue.options);
    const { rows } = await this.database.database.execute<{ name: string }>(sql`SELECT current_database() AS name`);
    const uri = new URL(serverUrl);
    uri.pathname = `/${rows[0].name}`;
    this.databaseUrl = uri.toString();
    const hostIdentity = await this.database.user('registered');
    const { party } = await this.database.party(hostIdentity, false);
    const quiz = await this.database.quiz(party.gameId, party.id);
    await this.database.database
      .update(parties)
      .set({ settings: { ...DEFAULT_PARTY_SETTINGS, questionReadingTimeSeconds: 0 } })
      .where(eq(parties.id, party.id));
    const playerIdentity = await this.database.user(true);
    await this.start(this.source);
    const join = { protocolVersion: PARTY_PROTOCOL_VERSION, partyId: party.id };
    const host = await this.source.client(hostIdentity.headers).joinOrCreate<PartyRoomState>('party', {
      ...join,
      intent: PartyConnectionIntent.REATTACH,
      commandId: uuidv7(),
    });
    this.rooms.push(host);
    host.reconnection.enabled = false;
    const player = await this.source.client(playerIdentity.headers).joinOrCreate<PartyRoomState>('party', {
      ...join,
      intent: PartyConnectionIntent.JOIN,
      commandId: uuidv7(),
      displayName: 'Failure qualification',
    });
    this.rooms.push(player);
    player.reconnection.enabled = false;
    const unansweredIdentity = await this.database.user(true);
    const unanswered = await this.source.client(unansweredIdentity.headers).joinOrCreate<PartyRoomState>('party', {
      ...join,
      intent: PartyConnectionIntent.JOIN,
      commandId: uuidv7(),
      displayName: 'Unanswered participant',
    });
    this.rooms.push(unanswered);
    unanswered.reconnection.enabled = false;
    await waitForPartyState(host, (state) => Boolean(state.common?.partyId));
    await host.request(PartyCommandKind.HOST, {
      commandId: uuidv7(),
      action: PartyHostAction.START,
      roundExecutionId: null,
    });
    await waitForPartyState(player, (state) => state.common?.roundState === PartyRoundState.OPEN);
    const answer = {
      commandId: uuidv7(),
      roundExecutionId: player.state.common.roundExecutionId,
      selectedActionId: quiz.answers[0].id,
    };
    const receipt = await player.request(PartyCommandKind.ANSWER, answer);
    await this.start(this.destination);
    const [source, destination] = await Promise.all(this.processes.map((process) => process.inspect()));
    assert(source.worker);
    const request = {
      installationId: source.installationId,
      workerInstanceId: source.workerInstanceId,
      platformReference: source.worker.platformReference,
      expectedGeneration: source.worker.generation,
      operationId: uuidv7(),
    };
    await this.database.drains.begin(request, {
      complete: true,
      observedAtMs: Date.now(),
      workers: [source, destination].map((observation) => {
        assert(observation.worker);
        return {
          workerInstanceId: observation.workerInstanceId,
          generation: observation.worker.generation,
          ...observation.statistics,
        };
      }),
    });
    const [transfer] = await this.database.database
      .select()
      .from(partyTransfers)
      .where(eq(partyTransfers.drainId, request.operationId));
    const operation = {
      version: 1 as const,
      kind: CoordinationOperationKind.TRANSFER,
      installationId: source.installationId,
      operationId: transfer.id,
    };
    return { party, host, player, hostIdentity, playerIdentity, answer, receipt, source, destination, operation, join };
  }

  async crash(process: DistributedRealtimeProcess) {
    const before = await process.inspect();
    assert(before.worker);
    await process.crash();
    // At this controlled boundary, actual exit is complete inventory evidence.
    await this.database.workers.retire(before.installationId, before.workerInstanceId, before.worker.generation);
  }

  async close() {
    const failures: unknown[] = [];
    for (const room of this.rooms) {
      if (room.connection?.isOpen) await room.leave().catch((error: unknown) => failures.push(error));
    }
    for (const result of await Promise.allSettled(this.processes.map((process) => process.close())))
      if (result.status === 'rejected') failures.push(result.reason);
    await this.database.close().catch((error: unknown) => failures.push(error));
    if (failures.length) throw new AggregateError(failures, 'Distributed failure fixture cleanup failed');
  }
}
