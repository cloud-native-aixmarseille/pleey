import assert from 'node:assert/strict';
import { PartyParticipantStatus, PartyRole } from '@pleey/domain/party';
import { describe, expect, it } from 'vitest';
import { WorkerLifecycleFixture } from '../../../test-utils/fixtures/worker-lifecycle.fixture.js';
import { HostPartyCommandPolicy } from '../../host/services/host-party-command-policy.js';
import { HostPartyLifecyclePolicy } from '../../host/services/host-party-lifecycle-policy.js';
import type { PartyCommandActor } from '../../shared/entities/party-command-actor.js';
import { PartyTransferKind, PartyTransferState } from '../enums/party-transfer-state.js';
import { PartyTransferPolicy } from './party-transfer-policy.js';

describe('PartyTransferPolicy', () => {
  it('binds continuation to the current identity and controller without allowing a second tab or undoing takeover', () => {
    // Arrange
    const fixture = new WorkerLifecycleFixture();
    const policy = new PartyTransferPolicy(new HostPartyCommandPolicy(new HostPartyLifecyclePolicy()));
    const transfer = fixture.transfer();
    const authority = { partyId: 'party', workerInstanceId: 'destination', generation: 2, leaseToken: 'lease' };
    const actor: PartyCommandActor = {
      role: PartyRole.PLAYER,
      participantId: 'participant',
      userId: 'user',
      sessionId: 'current-session',
      controllerId: 'new-seat',
      controllerGeneration: 4,
    };
    const proof = { hash: 'proof', commandId: 'attachment-command' };
    const party = { hostId: 'host', hostControllerId: 'host-seat', hostControllerGeneration: 1 };
    const participant = {
      id: 'participant',
      userId: 'user',
      status: PartyParticipantStatus.ADMITTED,
      controllerId: 'old-session',
      controllerGeneration: 4,
    };

    // Act + Assert
    expect(
      policy.continuation(transfer, authority, actor, { ...proof, hash: 'wrong-proof' }, party, participant),
    ).toBeNull();
    expect(
      policy.continuation(transfer, authority, { ...actor, userId: 'another-user' }, proof, party, participant),
    ).toBeNull();
    expect(
      policy.continuation(transfer, authority, actor, proof, party, { ...participant, controllerGeneration: 5 }),
    ).toBeNull();
    const controllers = policy.continuation(transfer, authority, actor, proof, party, participant);
    assert(controllers);
    expect(controllers[0].attachedControllerId).toBe('new-seat');
    const retry = policy.continuation(
      { ...transfer, controllers },
      authority,
      { ...actor, controllerId: 'retry-seat' },
      proof,
      party,
      { ...participant, controllerId: 'new-seat' },
    );
    expect(retry?.[0].attachedControllerId).toBe('retry-seat');
    expect(
      policy.continuation(
        { ...transfer, controllers: controllers.map((controller) => ({ ...controller, ready: true })) },
        authority,
        { ...actor, controllerId: 'retry-after-ready' },
        proof,
        party,
        { ...participant, controllerId: 'new-seat' },
      ),
    ).toBeNull();
    expect(
      policy.continuation(
        { ...transfer, state: PartyTransferState.COMPLETED },
        { ...authority, workerInstanceId: 'later-destination', generation: 3 },
        actor,
        proof,
        party,
        participant,
      ),
    ).toEqual(controllers);
    expect(policy.continuation(transfer, { ...authority, generation: 1 }, actor, proof, party, participant)).toBeNull();
    expect(
      policy.continuation(
        { ...transfer, controllers },
        authority,
        { ...actor, controllerId: 'observer-seat' },
        { ...proof, commandId: 'another-tab-command' },
        party,
        { ...participant, controllerId: 'new-seat' },
      ),
    ).toBeNull();
  });

  it('resumes when current eligible controllers are ready or the finite window expires', () => {
    // Arrange
    const fixture = new WorkerLifecycleFixture();
    const policy = new PartyTransferPolicy(new HostPartyCommandPolicy(new HostPartyLifecyclePolicy()));
    const controllers = [
      { participantId: 'participant', controllerGeneration: 4, status: PartyParticipantStatus.ADMITTED, ready: false },
    ];
    // Act + Assert
    expect(policy.mayResume(fixture.transfer(), controllers, 1099)).toBe(false);
    expect(policy.mayResume(fixture.transfer(), controllers, 1100)).toBe(true);
    expect(policy.mayResume(fixture.transfer(), [{ ...controllers[0], ready: true }], 100)).toBe(true);
    expect(policy.mayResume(fixture.transfer(), [{ ...controllers[0], controllerGeneration: 5 }], 100)).toBe(true);
  });

  it('preserves host-controlled continuation after a crash and preserves an existing pause', () => {
    // Arrange
    const fixture = new WorkerLifecycleFixture();
    const policy = new PartyTransferPolicy(new HostPartyCommandPolicy(new HostPartyLifecyclePolicy()));
    // Act + Assert
    expect(policy.mayResume(fixture.transfer({ kind: PartyTransferKind.RECOVERY }), [], 2000)).toBe(false);
    expect(policy.mayResume(fixture.transfer({ previouslyRunning: false }), [], 2000)).toBe(false);
  });
  it('keeps a valid reservation, converts expired source preparation to recovery and fences stale settlement after destination loss', () => {
    // Arrange
    const fixture = new WorkerLifecycleFixture();
    const policy = new PartyTransferPolicy(new HostPartyCommandPolicy(new HostPartyLifecyclePolicy()));
    const prepared = fixture.transfer({ state: PartyTransferState.PREPARED, destinationGeneration: null });
    const input = {
      operationId: 'new-operation',
      installationId: prepared.installationId,
      partyId: prepared.partyId,
      managedSource: true,
      previous: prepared,
      ownership: {
        workerInstanceId: prepared.sourceWorkerInstanceId,
        generation: prepared.sourceGeneration,
        occupied: true,
      },
    };
    // Act + Assert
    expect(policy.recoveryRequest(input)).toBe(prepared);
    const recovery = policy.recoveryRequest({ ...input, ownership: { ...input.ownership, occupied: false } });
    expect(recovery).toMatchObject({
      kind: PartyTransferKind.RECOVERY,
      state: PartyTransferState.PREPARED,
      destinationRoomId: prepared.destinationRoomId,
      previouslyRunning: false,
      controllers: [],
    });
    const active = fixture.transfer();
    const next = policy.recoveryRequest({
      ...input,
      previous: active,
      ownership: { workerInstanceId: active.destinationWorkerInstanceId, generation: 2, occupied: false },
    });
    assert(next);
    expect(next).toMatchObject({
      state: PartyTransferState.REQUESTED,
      sourceGeneration: 2,
      sourceWorkerInstanceId: active.destinationWorkerInstanceId,
      destinationWorkerInstanceId: null,
    });
    expect(() =>
      policy.observeSourceSettlement(next, {
        operationId: next.id,
        installationId: next.installationId,
        partyId: next.partyId,
        workerInstanceId: 'source',
        sourceGeneration: 1,
        settled: true,
      }),
    ).toThrow();
  });
});
