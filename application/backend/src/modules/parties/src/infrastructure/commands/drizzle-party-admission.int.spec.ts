import assert from 'node:assert/strict';
import { parties, partyParticipants } from '@pleey/backend-database/schema';
import { NativePasswordService } from '@pleey/backend-identity/infrastructure';
import { DrizzleSessionAccess } from '@pleey/backend-identity/persistence';
import { GameErrorCode } from '@pleey/domain/errors';
import { PartyConnectionIntent, PartyRole, PartySettingsPolicy } from '@pleey/domain/party';
import { eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { describe, expect, it } from 'vitest';
import type { PartyAttachmentInput } from '../../application/player/ports/party-admission.js';
import { AttachPartyConnectionUseCase } from '../../application/player/use-cases/attach-party-connection-use-case.js';
import { PartyAdmissionPolicy } from '../../domain/player/services/party-admission-policy.js';
import { PartyParticipationPolicy } from '../../domain/player/services/party-participation-policy.js';
import { PartyCommandPolicy } from '../../domain/shared/services/party-command-policy.js';
import { NativePartyFixture } from '../../test-utils/fixtures/integration/native-party.fixture.js';
import { DrizzlePartyLockStore } from '../ownership/drizzle-party-lock-store.js';
import { QueuedPartyCommandLane } from '../runtime/queued-party-command-lane.js';
import { DrizzlePartyAdmission } from './drizzle-party-admission.js';
import { DrizzlePartyCommandBoundary } from './drizzle-party-command-boundary.js';
import { DrizzlePartyParticipationPersistence } from './drizzle-party-participation-persistence.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;
describe('DrizzlePartyAdmission', () => {
  describe.skipIf(!serverUrl)('PostgreSQL', () => {
    it('protects new admissions, preserves password-free recovery, and requires explicit takeover and rejoin', async () => {
      // Arrange
      const fixture = new NativePartyFixture();
      const lane = new QueuedPartyCommandLane(20);
      const otherLane = new QueuedPartyCommandLane(20);
      // Act + Assert
      try {
        await fixture.open(serverUrl);
        const { party, host } = await fixture.party();
        assert(party.hostControllerId);
        const player = await fixture.user(true);
        const passwords = new NativePasswordService();
        const passwordHash = await passwords.hash('private-party-secret');
        await fixture.database.update(parties).set({ isPrivate: true, passwordHash }).where(eq(parties.id, party.id));
        const workerInstanceId = uuidv7();
        const ownership = new DrizzlePartyLockStore(fixture.database, workerInstanceId);
        const own = async (partyId: string) => {
          const leaseToken = uuidv7();
          const result = await ownership.acquire(partyId, leaseToken, 60_000);
          if (!result.acquired) throw new Error('Expected ownership');
          return { partyId, workerInstanceId, leaseToken, generation: result.fencingToken };
        };
        const authority = await own(party.id);
        const useCase = new AttachPartyConnectionUseCase(
          new DrizzlePartyAdmission(
            fixture.database,
            new PartyAdmissionPolicy(),
            new PartySettingsPolicy(),
            new DrizzleSessionAccess(),
          ),
          passwords,
        );
        const input: PartyAttachmentInput = {
          identity: { userId: player.user.id, sessionId: player.session.id },
          connectionId: uuidv7(),
          commandId: uuidv7(),
          role: PartyRole.PLAYER,
          intent: PartyConnectionIntent.JOIN,
          displayName: 'Aria',
          password: 'private-party-secret',
        };
        const attach = (value: PartyAttachmentInput) => useCase.execute(authority, lane, value);
        await expect(attach({ ...input, password: undefined })).rejects.toThrow(GameErrorCode.PARTY_PASSWORD_REQUIRED);
        await expect(attach({ ...input, password: 'wrong-password' })).rejects.toThrow(
          GameErrorCode.PARTY_PASSWORD_INVALID,
        );
        expect(await fixture.database.select().from(partyParticipants)).toEqual([]);
        const original = await attach(input);
        expect(original.role).toBe(PartyRole.PLAYER);
        await fixture.database
          .update(parties)
          .set({ passwordHash: null, passwordResetRequired: true })
          .where(eq(parties.id, party.id));
        const observer = await attach({
          ...input,
          commandId: uuidv7(),
          intent: PartyConnectionIntent.REATTACH,
          connectionId: uuidv7(),
          password: undefined,
        });
        expect(observer).toMatchObject({
          participantId: original.role === PartyRole.PLAYER ? original.participantId : '',
          controllerGeneration: 1,
        });
        const control = new DrizzlePartyParticipationPersistence(
          new DrizzlePartyCommandBoundary(fixture.database, new PartyCommandPolicy(), new DrizzleSessionAccess()),
          new PartyParticipationPolicy(),
        );
        const takeover = { authority, actor: observer, commandId: uuidv7() };
        const grant = await lane.run(() => control.takeControl(takeover, 1));
        assert(grant.receipt.controllerGeneration !== undefined);
        const current = { ...observer, controllerGeneration: grant.receipt.controllerGeneration };
        await expect(
          lane.run(() => control.leave({ authority, actor: original, commandId: uuidv7() })),
        ).rejects.toThrow();
        const leaving = { authority, actor: current, commandId: uuidv7() };
        const left = await lane.run(() => control.leave(leaving));
        expect((await lane.run(() => control.leave(leaving))).receipt).toEqual(left.receipt);
        await expect(
          attach({ ...input, commandId: uuidv7(), intent: PartyConnectionIntent.REATTACH, password: undefined }),
        ).rejects.toThrow();
        await fixture.database
          .update(parties)
          .set({ passwordHash, passwordResetRequired: false })
          .where(eq(parties.id, party.id));
        await expect(attach(input)).rejects.toThrow();
        const rejoined = await attach({ ...input, commandId: uuidv7(), connectionId: uuidv7() });
        expect(
          rejoined.role === PartyRole.PLAYER &&
            original.role === PartyRole.PLAYER &&
            rejoined.participantId === original.participantId,
        ).toBe(true);

        const other = await fixture.party();
        const otherAuthority = await own(other.party.id);
        const contender = await fixture.user(true);
        const competing = {
          ...input,
          identity: { userId: contender.user.id, sessionId: contender.session.id },
          commandId: uuidv7(),
          connectionId: uuidv7(),
        };
        const attempts = await Promise.allSettled([
          attach(competing),
          useCase.execute(otherAuthority, otherLane, { ...competing, commandId: uuidv7() }),
        ]);
        expect(attempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(1);
        expect(
          await fixture.database
            .select()
            .from(partyParticipants)
            .where(eq(partyParticipants.userId, contender.user.id)),
        ).toHaveLength(1);

        if (rejoined.role !== PartyRole.PLAYER) throw new Error('Expected participant');
        await control.kick(
          {
            authority,
            actor: {
              role: PartyRole.HOST,
              userId: host.user.id,
              sessionId: host.session.id,
              controllerId: party.hostControllerId,
              controllerGeneration: party.hostControllerGeneration,
            },
            commandId: uuidv7(),
          },
          rejoined.participantId,
        );
        await expect(
          attach({ ...input, commandId: uuidv7(), intent: PartyConnectionIntent.REATTACH }),
        ).rejects.toThrow();
        const readmitted = await attach({ ...input, commandId: uuidv7(), connectionId: uuidv7() });
        expect(readmitted).toMatchObject({
          participantId: rejoined.participantId,
          controllerGeneration: rejoined.controllerGeneration + 2,
        });
      } finally {
        await Promise.all([lane.close(), otherLane.close()]);
        await fixture.close();
      }
    });
  });
});
