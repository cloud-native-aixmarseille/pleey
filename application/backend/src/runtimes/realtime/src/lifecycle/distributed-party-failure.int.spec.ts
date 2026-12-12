import assert from 'node:assert/strict';
import {
  DatabasePartyStatus,
  parties,
  partyCommandReceipts,
  partyOwnership,
  roundExecutions,
} from '@pleey/backend-database/schema';
import { PartyTransferKind, PartyTransferState } from '@pleey/backend-parties/lifecycle';
import { PartyCommandKind, PartyRoundState } from '@pleey/domain/party';
import { and, eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { describe, expect, it, onTestFinished } from 'vitest';
import { DistributedPartyFailureFixture } from '../test-utils/fixtures/integration/distributed-party-failure.fixture.js';

const databaseUrl = process.env.PLEEY_TEST_DATABASE_URL;
const valkeyUrl = process.env.PLEEY_TEST_VALKEY_URL;
const temporalAddress = process.env.PLEEY_TEST_TEMPORAL_ADDRESS;

describe.skipIf(!databaseUrl || !valkeyUrl || !temporalAddress)('Distributed handover failures', () => {
  it('replaces a lost prepared destination while the source keeps its authority and running round', async () => {
    // Arrange: native room creation and process death cannot be represented by persistence-only tests.
    assert(databaseUrl && valkeyUrl && temporalAddress);
    const fixture = new DistributedPartyFailureFixture(valkeyUrl, temporalAddress);
    onTestFinished(() => fixture.close());
    const { party, answer, source, operation } = await fixture.open(databaseUrl);
    const prepared = await fixture.destination.advance(operation);
    expect(prepared.state).toBe(PartyTransferState.PREPARED);

    // Act
    await fixture.crash(fixture.destination);
    await fixture.database.transfers.reconcilePreparation(operation.operationId);
    const replacement = await fixture.start();
    const retried = await replacement.advance(operation);

    // Assert: preparation loss must never apply crash scoring to a healthy source.
    expect(retried).toMatchObject({ kind: PartyTransferKind.HANDOVER, state: PartyTransferState.PREPARED });
    expect(retried.destinationWorkerInstanceId).not.toBe(prepared.destinationWorkerInstanceId);
    const [ownership] = await fixture.database.database
      .select()
      .from(partyOwnership)
      .where(eq(partyOwnership.partyId, party.id));
    expect(ownership).toMatchObject({
      workerInstanceId: source.workerInstanceId,
      generation: prepared.sourceGeneration,
    });
    const [round] = await fixture.database.database
      .select()
      .from(roundExecutions)
      .where(eq(roundExecutions.id, answer.roundExecutionId));
    expect(round).toMatchObject({ state: PartyRoundState.OPEN, scoringExcluded: false });
    assert(prepared.destinationWorkerInstanceId && prepared.destinationRoomId && prepared.destinationWorkerGeneration);
    await expect(
      fixture.database.transfers.prepare({
        operationId: operation.operationId,
        workerInstanceId: prepared.destinationWorkerInstanceId,
        roomId: prepared.destinationRoomId,
        workerGeneration: prepared.destinationWorkerGeneration,
        sourceRoomId: prepared.sourceRoomId,
      }),
    ).rejects.toThrow('PARTY_COMMAND_NOT_AVAILABLE');
    expect((await replacement.advance(operation)).state).toBe(PartyTransferState.ACTIVE);
  }, 30000);

  it.each([PartyTransferState.PREPARED, PartyTransferState.TRANSFERRED])(
    'recovers loss of the authoritative process at %s without losing receipts or automatically resuming',
    async (boundary) => {
      // Arrange: PREPARED still belongs to the source; TRANSFERRED already belongs to the reserved destination.
      assert(databaseUrl && valkeyUrl && temporalAddress);
      const fixture = new DistributedPartyFailureFixture(valkeyUrl, temporalAddress);
      onTestFinished(() => fixture.close());
      const { party, answer, receipt, player, operation } = await fixture.open(databaseUrl);
      await fixture.destination.advance(operation);
      if (boundary === PartyTransferState.TRANSFERRED) await fixture.destination.cutover(operation);
      const lost = boundary === PartyTransferState.PREPARED ? fixture.source : fixture.destination;

      // Act: wait for actual lease/reservation expiry, without rewriting the database clock.
      await fixture.crash(lost);
      await expect
        .poll(async () => (await fixture.database.recoveries.request(operation.installationId, party.id))?.kind, {
          timeout: 6000,
          interval: 25,
        })
        .toBe(PartyTransferKind.RECOVERY);
      const recovery = await fixture.database.transfers.read(operation.operationId);
      assert(recovery);
      const successor = boundary === PartyTransferState.PREPARED ? fixture.destination : await fixture.start();
      if (recovery.state === PartyTransferState.REQUESTED)
        expect((await successor.advance(operation)).state).toBe(PartyTransferState.PREPARED);
      expect((await successor.advance(operation)).state).toBe(PartyTransferState.ACTIVE);
      assert(recovery.sourceWorkerInstanceId);
      await fixture.database.transfers.observeSourceSettlement({
        operationId: recovery.id,
        installationId: recovery.installationId,
        partyId: recovery.partyId,
        workerInstanceId: recovery.sourceWorkerInstanceId,
        sourceGeneration: recovery.sourceGeneration,
        settled: true,
      });
      expect((await successor.advance(operation)).state).toBe(PartyTransferState.COMPLETED);

      // Assert: repeated activity delivery cannot change the continuation policy or duplicate the accepted answer.
      await successor.advance(operation);
      const [current] = await fixture.database.database.select().from(parties).where(eq(parties.id, party.id));
      expect(current.status).toBe(DatabasePartyStatus.PAUSED);
      const [round] = await fixture.database.database
        .select()
        .from(roundExecutions)
        .where(eq(roundExecutions.id, answer.roundExecutionId));
      expect(round).toMatchObject({ state: PartyRoundState.INTERRUPTED, scoringExcluded: true });
      const receipts = await fixture.database.database
        .select()
        .from(partyCommandReceipts)
        .where(and(eq(partyCommandReceipts.partyId, party.id), eq(partyCommandReceipts.commandId, answer.commandId)));
      expect(receipts).toHaveLength(1);
      expect(receipts[0].outcome).toEqual(receipt);
      const [ownership] = await fixture.database.database
        .select()
        .from(partyOwnership)
        .where(eq(partyOwnership.partyId, party.id));
      expect(ownership.workerInstanceId).toBe((await successor.inspect()).workerInstanceId);
      expect(ownership.generation).toBeGreaterThan(recovery.sourceGeneration);
      if (player.connection.isOpen)
        await expect(player.request(PartyCommandKind.ANSWER, { ...answer, commandId: uuidv7() })).rejects.toBeDefined();
    },
    30000,
  );

  it('finishes the committed handover when the retired source disappears before activation', async () => {
    // Arrange
    assert(databaseUrl && valkeyUrl && temporalAddress);
    const fixture = new DistributedPartyFailureFixture(valkeyUrl, temporalAddress);
    onTestFinished(() => fixture.close());
    const { party, answer, operation } = await fixture.open(databaseUrl);
    await fixture.destination.advance(operation);
    const committed = await fixture.destination.cutover(operation);
    expect(committed.state).toBe(PartyTransferState.TRANSFERRED);

    // Act
    await fixture.crash(fixture.source);
    expect((await fixture.destination.advance(operation)).state).toBe(PartyTransferState.ACTIVE);
    assert(committed.sourceWorkerInstanceId);
    await fixture.database.transfers.observeSourceSettlement({
      operationId: committed.id,
      installationId: committed.installationId,
      partyId: committed.partyId,
      workerInstanceId: committed.sourceWorkerInstanceId,
      sourceGeneration: committed.sourceGeneration,
      settled: true,
    });
    await expect
      .poll(async () => (await fixture.destination.advance(operation)).state, { timeout: 2000 })
      .toBe(PartyTransferState.COMPLETED);

    // Assert: the successor's valid authority prevents a second recovery or interruption of this round.
    expect(await fixture.database.recoveries.request(operation.installationId, party.id)).toBeNull();
    const [current] = await fixture.database.database.select().from(parties).where(eq(parties.id, party.id));
    expect(current.status).toBe(DatabasePartyStatus.ACTIVE);
    const [round] = await fixture.database.database
      .select()
      .from(roundExecutions)
      .where(eq(roundExecutions.id, answer.roundExecutionId));
    expect(round).toMatchObject({ state: PartyRoundState.OPEN, scoringExcluded: false });
    expect(round.closesAt?.getTime()).toBeGreaterThan(Date.now());
  }, 30000);
});
