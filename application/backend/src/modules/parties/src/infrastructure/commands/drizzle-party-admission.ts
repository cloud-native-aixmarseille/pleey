import { createHash } from 'node:crypto';
import { DatabasePartySettingsMapper } from '@pleey/backend-database/mapping';
import type { Database } from '@pleey/backend-database/runtime';
import { parties, partyCommandReceipts, partyParticipants, users } from '@pleey/backend-database/schema';
import { PartyConnectionIntent, PartyParticipantStatus, PartyRole, PartyStatus } from '@pleey/domain/party';
import { and, eq, isNull } from 'drizzle-orm';
import type {
  PartyAdmission,
  PartyAdmissionChallenge,
  PartyAttachmentInput,
} from '../../application/player/ports/party-admission.js';
import { PartyCommandNotAvailableError } from '../../domain/errors/party-command-not-available.error.js';
import { PartyAdmissionPolicy } from '../../domain/player/services/party-admission-policy.js';
import type { PartyAuthority } from '../../domain/shared/entities/party-authority.js';
import type { PartyCommandActor } from '../../domain/shared/entities/party-command-actor.js';
import { lockPartyAuthority } from '../ownership/lock-party-authority.js';
import { currentPartyIdentity } from './current-party-identity.js';

export class DrizzlePartyAdmission implements PartyAdmission {
  constructor(
    private readonly database: Database,
    private readonly policy: PartyAdmissionPolicy,
    private readonly settings: DatabasePartySettingsMapper,
  ) {}

  async inspect(partyId: string, input: PartyAttachmentInput): Promise<PartyAdmissionChallenge> {
    const [party] = await this.database
      .select({ hash: parties.passwordHash, private: parties.isPrivate, hostId: parties.hostId })
      .from(parties)
      .where(and(eq(parties.id, partyId), isNull(parties.deletedAt)));
    if (!party) throw new PartyCommandNotAvailableError({ operation: 'drizzle-party-admission' });
    const [participant] = await this.database
      .select({ status: partyParticipants.status })
      .from(partyParticipants)
      .where(and(eq(partyParticipants.partyId, partyId), eq(partyParticipants.userId, input.identity.userId)));
    const role = input.role ?? (party.hostId === input.identity.userId ? PartyRole.HOST : PartyRole.PLAYER);
    return {
      role,
      passwordHash: party.hash,
      passwordRequired:
        role === PartyRole.PLAYER &&
        party.private &&
        ![PartyParticipantStatus.ADMITTED, PartyParticipantStatus.FINISHED].includes(participant?.status ?? ''),
    };
  }

  async attach(
    authority: PartyAuthority,
    input: Omit<PartyAttachmentInput, 'password' | 'role'> & { readonly role: PartyRole.HOST | PartyRole.PLAYER },
    challenge: PartyAdmissionChallenge,
  ): Promise<PartyCommandActor> {
    return this.database.transaction(async (transaction) => {
      // Exclusive identity lock serializes claims across different party owners.
      await transaction.select({ id: users.id }).from(users).where(eq(users.id, input.identity.userId)).for('update');
      await lockPartyAuthority(transaction, authority);
      const [party] = await transaction
        .select({
          id: parties.id,
          hostId: parties.hostId,
          status: parties.status,
          revision: parties.revision,
          hostControllerId: parties.hostControllerId,
          hostControllerGeneration: parties.hostControllerGeneration,
          isPrivate: parties.isPrivate,
          passwordHash: parties.passwordHash,
          passwordResetRequired: parties.passwordResetRequired,
          settings: parties.settings,
        })
        .from(parties)
        .where(and(eq(parties.id, authority.partyId), isNull(parties.deletedAt)))
        .for('update');
      if (!party) throw new PartyCommandNotAvailableError({ operation: 'drizzle-party-admission' });
      const user = await currentPartyIdentity(transaction, input.identity);
      const controller = { ...input.identity, controllerId: input.connectionId, controllerGeneration: 0 };
      const semanticHash = createHash('sha256')
        .update(
          JSON.stringify([
            'admission',
            input.role,
            input.intent,
            input.displayName?.trim() ?? null,
            input.avatarSeed ?? null,
          ]),
        )
        .digest('hex');
      const scope = `admission:${input.role}:${user.id}`;
      const [receipt] = await transaction
        .select()
        .from(partyCommandReceipts)
        .where(
          and(
            eq(partyCommandReceipts.partyId, party.id),
            eq(partyCommandReceipts.actorScope, scope),
            eq(partyCommandReceipts.commandId, input.commandId),
          ),
        );
      if (receipt && receipt.payloadHash !== semanticHash)
        throw new PartyCommandNotAvailableError({ reason: 'commandIdConflict' });
      if (input.role === PartyRole.HOST) {
        if (party.hostId !== user.id || user.isAnonymous)
          throw new PartyCommandNotAvailableError({ reason: 'hostRequired' });
        // Only the first ever host attachment grants control implicitly. Reloads observe.
        if (party.hostControllerGeneration === 0 && party.hostControllerId === null) {
          await transaction
            .update(parties)
            .set({ hostControllerId: input.connectionId, hostControllerGeneration: 1, revision: party.revision + 1 })
            .where(eq(parties.id, party.id));
          await transaction.insert(partyCommandReceipts).values({
            partyId: party.id,
            actorScope: scope,
            commandId: input.commandId,
            payloadHash: semanticHash,
            outcome: { kind: 'host-attachment', revision: party.revision + 1 },
          });
          return { ...controller, role: PartyRole.HOST, controllerGeneration: 1 };
        }
        return { ...controller, role: PartyRole.HOST, controllerGeneration: party.hostControllerGeneration };
      }
      const [participant] = await transaction
        .select()
        .from(partyParticipants)
        .where(and(eq(partyParticipants.partyId, party.id), eq(partyParticipants.userId, user.id)))
        .for('update');
      if (
        participant &&
        [PartyParticipantStatus.ADMITTED, PartyParticipantStatus.FINISHED].includes(participant.status)
      ) {
        return {
          ...controller,
          role: PartyRole.PLAYER,
          participantId: participant.id,
          controllerGeneration: participant.controllerGeneration,
        };
      }
      if (input.intent !== PartyConnectionIntent.JOIN || receipt)
        throw new PartyCommandNotAvailableError({ reason: 'explicitAdmissionRequired' });
      if (
        party.isPrivate &&
        (!challenge.passwordRequired || !challenge.passwordHash || challenge.passwordHash !== party.passwordHash)
      ) {
        throw new PartyCommandNotAvailableError({ reason: 'admissionProtectionChanged' });
      }
      const [active] = await transaction
        .select({ partyId: partyParticipants.partyId })
        .from(partyParticipants)
        .where(and(eq(partyParticipants.userId, user.id), eq(partyParticipants.activePlayerClaim, true)));
      const displayName = user.isAnonymous ? (input.displayName?.trim() ?? '') : user.username;
      this.policy.assertNewPlayer({
        partyId: party.id,
        partyStatus: PartyStatus[party.status.toUpperCase() as keyof typeof PartyStatus],
        activePartyId: active?.partyId ?? null,
        hostIsPlayer: party.hostId === user.id,
        displayName,
        settings: this.settings.toPartySettings(party.settings),
        passwordResetRequired: party.passwordResetRequired,
      });
      const values = {
        status: PartyParticipantStatus.ADMITTED,
        activePlayerClaim: true,
        controllerId: input.connectionId,
        controllerGeneration: (participant?.controllerGeneration ?? 0) + 1,
        displayName,
        avatarSeed: input.avatarSeed ?? user.id,
        departureReason: null,
        departedAt: null,
      };
      const [admitted] = participant
        ? await transaction
            .update(partyParticipants)
            .set(values)
            .where(eq(partyParticipants.id, participant.id))
            .returning()
        : await transaction
            .insert(partyParticipants)
            .values({ ...values, partyId: party.id, userId: user.id })
            .returning();
      await transaction
        .update(parties)
        .set({ revision: party.revision + 1 })
        .where(eq(parties.id, party.id));
      await transaction.insert(partyCommandReceipts).values({
        partyId: party.id,
        actorScope: scope,
        commandId: input.commandId,
        payloadHash: semanticHash,
        outcome: { kind: 'admission', participantId: admitted.id, revision: party.revision + 1 },
      });
      return {
        ...controller,
        role: PartyRole.PLAYER,
        participantId: admitted.id,
        controllerGeneration: admitted.controllerGeneration,
      };
    });
  }
}
