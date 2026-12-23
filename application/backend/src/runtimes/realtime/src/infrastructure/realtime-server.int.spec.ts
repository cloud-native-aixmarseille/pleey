import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { matchMaker } from '@colyseus/core';
import { Global, Module } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { getDrizzleToken } from '@pleey/backend-database/runtime';
import { identityRetirements, partyParticipants, scores, users } from '@pleey/backend-database/schema';
import { NativeAuthenticationProvider } from '@pleey/backend-identity/infrastructure';
import { IdentityMaintenanceFixture } from '@pleey/backend-identity/testing';
import { PgBoss } from '@pleey/backend-jobs/runtime';
import { PartyIdentityMutationPolicy } from '@pleey/backend-parties/domain';
import {
  PARTY_RUNTIME_QUEUE,
  PgBossPartyIdentityDelivery,
  partyRuntimeQueue,
} from '@pleey/backend-parties/infrastructure';
import { DrizzleGuestParticipationRetirement } from '@pleey/backend-parties/persistence';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { RealtimeRuntimeModule } from '../composition/realtime-runtime-module.js';
import { RealtimeServer } from './realtime-server.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;

describe.each([
  { provider: 'PGlite', url: undefined, enabled: true },
  { provider: 'PostgreSQL', url: serverUrl, enabled: Boolean(serverUrl) },
])('$provider realtime startup and durable delivery', ({ url, enabled }) => {
  it.skipIf(!enabled)(
    'reconstructs without browsers and finishes accepted retirement after its caller stops waiting',
    async () => {
      // Nest lifecycle, pg-boss delivery and native room RPC must share the same authority.
      const fixture = new IdentityMaintenanceFixture();
      let runtime: TestingModule | undefined;
      try {
        const authentication = await fixture.open(url);
        fixture.configureRetirement(new DrizzleGuestParticipationRetirement(new PartyIdentityMutationPolicy()));
        await fixture.jobs.createQueue(partyRuntimeQueue.name, partyRuntimeQueue.options);
        const response = await authentication.api.signInAnonymous({ asResponse: true });
        const guest = await authentication.api.getSession({ headers: fixture.headers(response) });
        if (!guest) throw new Error('Expected native identity');
        const participant = await fixture.participation(guest.user.id, null);
        const idleIdentity = await authentication.api.signInAnonymous({ asResponse: true });
        const idleSession = await authentication.api.getSession({ headers: fixture.headers(idleIdentity) });
        if (!idleSession) throw new Error('Expected idle party identity');
        const idle = await fixture.participation(idleSession.user.id, null);
        await fixture.database
          .insert(scores)
          .values({ partyId: participant.partyId, participantId: participant.id, points: 400 });
        await fixture.age(guest.user.id);
        await fixture.expireSessions(guest.user.id);
        await fixture.retirement.acceptCandidates(100);
        const [retirement] = await fixture.database.select().from(identityRetirements);
        const pendingOperations = await fixture.retirement.pending(retirement);
        assert(pendingOperations);
        const [operation] = pendingOperations;
        const delivery = new PgBossPartyIdentityDelivery(fixture.jobs);
        const caller = new AbortController();
        const accepted = delivery.expire(operation, caller.signal);
        const rejected = expect(accepted).rejects.toThrow();
        const pendingDeadline = AbortSignal.timeout(2000);
        while ((await fixture.jobs.findJobs(PARTY_RUNTIME_QUEUE, { limit: 1 })).length === 0) {
          await delay(10, undefined, { signal: pendingDeadline });
        }
        caller.abort(new Error('CALLER_DISCONNECTED'));
        await rejected;

        @Global()
        @Module({
          providers: [
            { provide: getDrizzleToken(), useValue: fixture.database },
            { provide: PgBoss, useValue: fixture.jobs },
            { provide: NativeAuthenticationProvider, useValue: authentication },
          ],
          exports: [getDrizzleToken(), PgBoss, NativeAuthenticationProvider],
        })
        class TestResources {}

        runtime = await Test.createTestingModule({
          imports: [
            TestResources,
            RealtimeRuntimeModule.register({
              commandFingerprintSecret: 'test-fingerprint-secret-at-least-32-bytes',
              port: 0,
              hostname: '127.0.0.1',
              origins: ['http://localhost:3000'],
              leaseDurationMs: 60_000,
              lockStoreTimeoutMs: 5000,
              maximumPendingCommands: 512,
              patchIntervalMs: 20,
              reconnectionSeconds: 1,
              maxConnectionsPerParty: 1024,
              maxMessagesPerSecond: 100,
            }),
          ],
        }).compile();
        await runtime.init();
        expect(runtime.get(RealtimeServer).isReady).toBe(true);
        await delivery.expire(operation);
        await fixture.retirement.finish(retirement);
        const rooms = await matchMaker.query({ name: 'party', partyId: participant.partyId });
        expect(rooms).toHaveLength(1);
        expect(rooms[0].clients).toBe(0);
        const recoveryDeadline = AbortSignal.timeout(3000);
        while ((await matchMaker.query({ name: 'party', partyId: idle.partyId })).length === 0) {
          await delay(10, undefined, { signal: recoveryDeadline });
        }
        expect(
          await fixture.database.select().from(partyParticipants).where(eq(partyParticipants.id, participant.id)),
        ).toMatchObject([
          { id: participant.id, userId: null, activePlayerClaim: false, departureReason: 'IDENTITY_EXPIRED' },
        ]);
        expect(await fixture.database.select().from(users).where(eq(users.id, guest.user.id))).toEqual([]);
        expect(await fixture.database.select().from(scores)).toMatchObject([
          { participantId: participant.id, points: 400 },
        ]);
      } finally {
        await runtime?.close();
        await fixture.close();
      }
    },
    15_000,
  );
});
