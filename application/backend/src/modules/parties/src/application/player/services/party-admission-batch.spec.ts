import { createHash } from 'node:crypto';
import { PartyConnectionIntent, PartyParticipantStatus, PartyRole } from '@pleey/domain/party';
import { describe, expect, it } from 'vitest';
import { PartyAdmissionBatchFixture } from '../../../test-utils/fixtures/party-admission-batch.fixture.js';
import { WorkerLifecycleFixture } from '../../../test-utils/fixtures/worker-lifecycle.fixture.js';

describe('PartyAdmissionBatch', () => {
  it('resolves reattachment roles from current party facts without granting new private-party admission', () => {
    // Arrange
    const fixture = new PartyAdmissionBatchFixture();
    const host = fixture.request({
      intent: PartyConnectionIntent.REATTACH,
      role: undefined,
      identity: { userId: 'host', sessionId: 'host-session' },
    });
    const guest = fixture.request({ intent: PartyConnectionIntent.REATTACH, role: undefined });
    const facts = fixture.facts();
    // Act
    const outcome = fixture.batch.decide(
      [
        { ...host, challenge: null },
        { ...guest, challenge: null },
      ],
      {
        ...facts,
        party: { ...facts.party, isPrivate: true, passwordHash: 'unverified-hash' },
        usersBySession: new Map([
          ...facts.usersBySession,
          ['host-session', { id: 'host', username: 'Host', isAnonymous: false }],
        ]),
      },
    );
    // Assert
    expect(outcome.results.map((result) => result.status)).toEqual(['fulfilled', 'rejected']);
    expect(outcome.results[0]).toMatchObject({ value: { actor: { role: PartyRole.HOST } } });
    expect(outcome.admissions).toEqual([]);
  });

  it('retains accepted joins across a rejected neighbor and reconciles same-batch duplicate/conflicting commands', () => {
    // Arrange
    const fixture = new PartyAdmissionBatchFixture();
    const request = fixture.request();
    const requests = [
      request,
      fixture.request({ identity: { userId: 'revoked', sessionId: 'expired' } }),
      request,
      fixture.request({ displayName: 'Changed input' }),
    ];
    // Act
    const outcome = fixture.batch.decide(requests, fixture.facts());
    // Assert
    expect(outcome.results.map((result) => result.status)).toEqual(['fulfilled', 'rejected', 'fulfilled', 'rejected']);
    expect(outcome.admissions).toHaveLength(1);
    expect(outcome.receipts).toHaveLength(1);
    expect(outcome.party.revision).toBe(1);
    expect(outcome.results[0]).toEqual(outcome.results[2]);
  });

  it('consumes one continuation across same-batch lost-response retries without granting a competing command', () => {
    // Arrange
    const fixture = new PartyAdmissionBatchFixture();
    const transfer = new WorkerLifecycleFixture().transfer();
    const proof = 'native-room:reconnection-token';
    const request = fixture.request({ intent: PartyConnectionIntent.REATTACH, reconnectionProof: proof });
    const retry = fixture.request({ ...request.input, connectionId: 'retry-seat' });
    const other = fixture.request({ ...request.input, connectionId: 'observer-seat', commandId: 'other-command' });
    const facts = fixture.facts({
      participants: [
        {
          id: 'participant',
          userId: 'user',
          status: PartyParticipantStatus.ADMITTED,
          controllerId: 'old-session',
          controllerGeneration: 4,
        },
      ],
      transfers: [
        {
          ...transfer,
          controllers: transfer.controllers.map((controller) => ({
            ...controller,
            proofHash: createHash('sha256').update(proof).digest('hex'),
          })),
        },
      ],
    });
    // Act
    const outcome = fixture.batch.decide([request, retry, other], facts);
    // Assert
    expect(outcome.results.every((result) => result.status === 'fulfilled')).toBe(true);
    expect(outcome.controllers).toEqual(new Map([['participant', 'retry-seat']]));
    expect(outcome.transfers).toHaveLength(1);
    expect(outcome.transfers[0].controllers[0]).toMatchObject({
      attachedControllerId: 'retry-seat',
      attachmentCommandId: 'command',
    });
    expect(outcome.admissions).toEqual([]);
    expect(outcome.party.revision).toBe(0);
  });
});
