import assert from 'node:assert/strict';
import { authSessions, parties, partyCommandReceipts } from '@pleey/backend-database/schema';
import { NativePasswordService } from '@pleey/backend-identity/infrastructure';
import { DrizzleSessionAccess } from '@pleey/backend-identity/persistence';
import { GameErrorCode } from '@pleey/domain/errors';
import { PartyCommandKind } from '@pleey/domain/party';
import { eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ReplacePartyPasswordUseCase } from '../../application/host/use-cases/replace-party-password-use-case.js';
import { PartyCommandPolicy } from '../../domain/shared/services/party-command-policy.js';
import { NativePartyFixture } from '../../test-utils/fixtures/integration/native-party.fixture.js';
import { QueuedPartyCommandLane } from '../runtime/queued-party-command-lane.js';
import { DrizzlePartyCommandBoundary } from './drizzle-party-command-boundary.js';
import { DrizzlePartyPasswordPersistence } from './drizzle-party-password-persistence.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;

describe('DrizzlePartyPasswordPersistence', () => {
  describe.skipIf(!serverUrl)('PostgreSQL', () => {
    const fixture = new NativePartyFixture();
    beforeAll(async () => {
      await fixture.open(serverUrl);
    });
    afterAll(async () => {
      await fixture.close();
    });

    it('reconciles simultaneous salted hashes without retaining a fast verifier or reinstating an old password', async () => {
      // Arrange
      const command = await fixture.passwordCommand();
      const passwords = new NativePasswordService();
      const persistence = new DrizzlePartyPasswordPersistence(
        new DrizzlePartyCommandBoundary(fixture.database, new PartyCommandPolicy(), new DrizzleSessionAccess()),
        new PartyCommandPolicy(),
      );
      const useCase = new ReplacePartyPasswordUseCase(passwords, persistence);
      const lane = new QueuedPartyCommandLane(4);
      const original = 'original-private-password';
      const replacement = 'replacement-private-password';

      // Act + Assert
      try {
        const results = await Promise.all([
          useCase.execute(command, lane, original),
          useCase.execute(command, lane, original),
        ]);
        expect(results.filter((result) => !result.replayed)).toHaveLength(1);
        expect(results[0].receipt).toEqual(results[1].receipt);
        const [party] = await fixture.database.select().from(parties).where(eq(parties.id, command.authority.partyId));
        const receipts = await fixture.database
          .select()
          .from(partyCommandReceipts)
          .where(eq(partyCommandReceipts.partyId, party.id));
        expect(receipts).toHaveLength(1);
        // The private receipt retains only the same expensive verifier used by admission.
        expect(receipts[0].payloadHash).toBe(`${PartyCommandKind.PASSWORD}:${party.passwordHash}`);
        assert(party.passwordHash);
        expect(await passwords.compare(original, party.passwordHash)).toBe(true);

        await useCase.execute({ ...command, commandId: uuidv7() }, lane, replacement);
        expect(await useCase.execute(command, lane, original)).toMatchObject({
          receipt: results[0].receipt,
          replayed: true,
        });
        const [current] = await fixture.database.select().from(parties).where(eq(parties.id, party.id));
        expect(current.revision).toBe(2);
        assert(current.passwordHash);
        expect(await passwords.compare(replacement, current.passwordHash)).toBe(true);
      } finally {
        await lane.close();
      }
    });

    it.each(['session revocation', 'receipt removal'])('rechecks %s after slow replay verification', async (change) => {
      // Arrange
      const command = await fixture.passwordCommand();
      const passwords = new NativePasswordService();
      const persistence = new DrizzlePartyPasswordPersistence(
        new DrizzlePartyCommandBoundary(fixture.database, new PartyCommandPolicy(), new DrizzleSessionAccess()),
        new PartyCommandPolicy(),
      );
      const useCase = new ReplacePartyPasswordUseCase(passwords, persistence);
      const lane = new QueuedPartyCommandLane(4);
      const password = 'private-password-for-replay';
      const nativeCompare = passwords.compare.bind(passwords);

      // Act + Assert
      try {
        await useCase.execute(command, lane, password);
        vi.spyOn(passwords, 'compare').mockImplementationOnce(async (input, verifier) => {
          const matches = await nativeCompare(input, verifier);
          if (change === 'session revocation') {
            await fixture.database.delete(authSessions).where(eq(authSessions.id, command.actor.sessionId));
          } else {
            await fixture.database
              .delete(partyCommandReceipts)
              .where(eq(partyCommandReceipts.partyId, command.authority.partyId));
          }
          return matches;
        });
        await expect(useCase.execute(command, lane, password)).rejects.toThrow(
          GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE,
        );
        const [party] = await fixture.database.select().from(parties).where(eq(parties.id, command.authority.partyId));
        expect(party.revision).toBe(1);
      } finally {
        await lane.close();
      }
    });

    it('rejects a command ID already used by a non-password action without treating its digest as a password hash', async () => {
      // Arrange
      const command = await fixture.passwordCommand();
      const boundary = new DrizzlePartyCommandBoundary(
        fixture.database,
        new PartyCommandPolicy(),
        new DrizzleSessionAccess(),
      );
      const useCase = new ReplacePartyPasswordUseCase(
        new NativePasswordService(),
        new DrizzlePartyPasswordPersistence(boundary, new PartyCommandPolicy()),
      );
      const lane = new QueuedPartyCommandLane(4);
      await boundary.execute(command, [PartyCommandKind.HOST], async (_transaction, { party }) => ({
        receipt: { kind: PartyCommandKind.HOST, commandId: command.commandId, revision: party.revision + 1 },
        projection: undefined,
      }));

      // Act + Assert
      try {
        await expect(useCase.execute(command, lane, 'valid-private-password')).rejects.toThrow(
          GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE,
        );
      } finally {
        await lane.close();
      }
    });
  });
});
