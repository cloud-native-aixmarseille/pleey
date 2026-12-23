import {
  authAccounts,
  authSessions,
  identityRetirements,
  identityTransfers,
  partyParticipants,
  scores,
  users,
} from '@pleey/backend-database/schema';
import type { GuestRetirementOperation } from '@pleey/backend-identity/api';
import { GUEST_RETIREMENT_QUEUE } from '@pleey/backend-identity/infrastructure';
import { IdentityMaintenanceFixture } from '@pleey/backend-identity/testing';
import { PartyIdentityMutationPolicy } from '@pleey/backend-parties/domain';
import { DrizzleGuestParticipationRetirement } from '@pleey/backend-parties/persistence';
import { IdentityTransferState } from '@pleey/domain/identity';
import { PartyParticipantStatus } from '@pleey/domain/party';
import { eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { describe, expect, it } from 'vitest';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;

describe('DrizzleGuestRetirement', () => {
  describe.each([
    { provider: 'PGlite', url: undefined, enabled: true },
    { provider: 'PostgreSQL', url: serverUrl, enabled: Boolean(serverUrl) },
  ])('$provider guest retirement', ({ url, enabled }) => {
    it.skipIf(!enabled)(
      'applies the one-hour policy without deleting history or bypassing live party expiry',
      async () => {
        const fixture = new IdentityMaintenanceFixture();
        try {
          const auth = await fixture.open(url);
          fixture.configureRetirement(new DrizzleGuestParticipationRetirement(new PartyIdentityMutationPolicy()));
          const ids: string[] = [];
          for (let index = 0; index < 6; index++) {
            const guest = await auth.api.signInAnonymous();
            ids.push(guest.user.id);
            if (index !== 0) await fixture.age(guest.user.id);
          }
          const active = await fixture.participation(ids[2], null);
          const historical = await fixture.participation(ids[3], new Date(Date.now() - 2 * 3600_000));
          await fixture.database
            .insert(scores)
            .values({ partyId: historical.partyId, participantId: historical.id, points: 400 });
          await fixture.participation(ids[4], new Date());
          const expired = await fixture.participation(ids[5], null);
          await fixture.expireSessions(ids[5]);

          expect(await fixture.retirement.acceptCandidates(100)).toBe(3);
          expect(await fixture.retirement.acceptCandidates(100)).toBe(0);
          const jobs = await fixture.jobs.fetch<GuestRetirementOperation>(GUEST_RETIREMENT_QUEUE, { batchSize: 10 });
          expect(jobs.map((job) => job.data.userId).sort()).toEqual([ids[1], ids[3], ids[5]].sort());
          for (const job of jobs) {
            const pending = await fixture.retirement.pending(job.data);
            if (job.data.userId === ids[5]) {
              expect(pending).toEqual([{ ...job.data, partyId: expired.partyId, participantId: expired.id }]);
              await expect(fixture.retirement.finish(job.data)).rejects.toThrow(
                'GUEST_RETIREMENT_PARTICIPATION_PENDING',
              );
              await fixture.jobs.deleteJob(GUEST_RETIREMENT_QUEUE, job);
              await fixture.retirement.reconcilePending(100);
              expect(await fixture.jobs.findJobs(GUEST_RETIREMENT_QUEUE, { id: job.id })).toMatchObject([
                { data: { operationId: job.id } },
              ]);
            } else {
              expect(pending).toEqual([]);
              await fixture.retirement.finish(job.data);
              await fixture.retirement.finish(job.data);
              expect(
                await fixture.database.select().from(authSessions).where(eq(authSessions.userId, job.data.userId)),
              ).toEqual([]);
            }
          }
          expect(await fixture.database.select().from(scores)).toMatchObject([
            { participantId: historical.id, points: 400 },
          ]);
          expect(
            await fixture.database.select().from(partyParticipants).where(eq(partyParticipants.id, historical.id)),
          ).toMatchObject([{ userId: null, displayName: 'Captured guest', status: PartyParticipantStatus.FINISHED }]);
          expect(
            await fixture.database.select().from(partyParticipants).where(eq(partyParticipants.id, active.id)),
          ).toMatchObject([{ userId: ids[2], activePlayerClaim: true }]);
        } finally {
          await fixture.close();
        }
      },
      30_000,
    );

    it.skipIf(!enabled)(
      'protects verified transfers and rejects native renewal after retirement intent commits',
      async () => {
        const fixture = new IdentityMaintenanceFixture();
        try {
          const auth = await fixture.open(url);
          fixture.configureRetirement(new DrizzleGuestParticipationRetirement(new PartyIdentityMutationPolicy()));
          const response = await auth.api.signInAnonymous({ asResponse: true });
          const headers = fixture.headers(response);
          const session = await auth.api.getSession({ headers });
          if (!session) throw new Error('Expected anonymous native session');
          await fixture.age(session.user.id);
          const [transfer] = await fixture.database
            .insert(identityTransfers)
            .values({
              sourceIdentityId: session.user.id,
              sourceUserId: session.user.id,
              sourceSessionId: session.session.id,
              state: IdentityTransferState.PREPARED,
              expiresAt: new Date(0),
            })
            .returning();
          expect(await fixture.retirement.acceptCandidates(100)).toBe(0);
          // Only the serialized timeout operation may terminalize an expired transfer.
          await fixture.database
            .update(identityTransfers)
            .set({ state: IdentityTransferState.EXPIRED, terminalAt: new Date() })
            .where(eq(identityTransfers.id, transfer.id));
          expect(await fixture.retirement.acceptCandidates(100)).toBe(1);
          await fixture.database
            .update(authSessions)
            .set({ expiresAt: new Date(Date.now() + 5 * 86400_000) })
            .where(eq(authSessions.id, session.session.id));
          expect((await auth.api.getSession({ headers, method: 'POST', asResponse: true })).status).toBe(401);
          const [operation] = await fixture.database.select().from(identityRetirements);
          expect(await fixture.retirement.pending({ ...operation, generation: operation.generation + 1 })).toBeNull();
          await fixture.retirement.pending(operation);
          await fixture.retirement.finish(operation);
          expect(await fixture.database.select().from(identityTransfers)).toMatchObject([
            { sourceUserId: null, sourceIdentityId: session.user.id },
          ]);

          const anomalous = await auth.api.signInAnonymous();
          await fixture.age(anomalous.user.id);
          await fixture.database
            .insert(authAccounts)
            .values({ accountId: uuidv7(), providerId: 'credential', userId: anomalous.user.id });
          await expect(fixture.retirement.acceptCandidates(100)).rejects.toThrow(
            'GUEST_RETIREMENT_OWNERSHIP_INVARIANT',
          );
          expect(await fixture.database.select().from(identityRetirements)).toEqual([]);
          expect(await fixture.database.select().from(users).where(eq(users.id, anomalous.user.id))).toHaveLength(1);
        } finally {
          await fixture.close();
        }
      },
      30_000,
    );
  });
});
