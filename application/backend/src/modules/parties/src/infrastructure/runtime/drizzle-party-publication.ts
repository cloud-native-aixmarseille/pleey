import type { Database } from '@pleey/backend-database/runtime';
import { authSessions, identityRetirements, parties, partyParticipants, users } from '@pleey/backend-database/schema';
import { PartyParticipantStatus, PartyRole } from '@pleey/domain/party';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { PartyPublication, PartyPublicationGrant } from '../../application/shared/ports/party-publication.js';
import type { PartyAuthority } from '../../domain/shared/entities/party-authority.js';
import type { PartyCommandActor } from '../../domain/shared/entities/party-command-actor.js';
import { lockPartyAuthority } from '../ownership/lock-party-authority.js';

export class DrizzlePartyPublication implements PartyPublication {
  constructor(private readonly database: Database) {}

  async publish(
    authority: PartyAuthority,
    actors: readonly PartyCommandActor[],
    enqueue: (authorized: ReadonlyMap<PartyCommandActor, PartyPublicationGrant>) => void,
  ): Promise<void> {
    if (actors.length === 0) return;
    await this.database.transaction(async (transaction) => {
      // Match the identity-first order of command commits and native authentication.
      const userIds = [...new Set(actors.map((actor) => actor.userId))].sort();
      await transaction
        .select({ id: users.id })
        .from(users)
        .where(inArray(users.id, userIds))
        .orderBy(users.id)
        .for('share');
      await lockPartyAuthority(transaction, authority);
      const [party] = await transaction
        .select({
          hostId: parties.hostId,
          controllerId: parties.hostControllerId,
          controllerGeneration: parties.hostControllerGeneration,
        })
        .from(parties)
        .where(and(eq(parties.id, authority.partyId), isNull(parties.deletedAt)))
        .for('share');
      const sessions = await transaction
        .select({ id: authSessions.id, userId: authSessions.userId, expiresAt: authSessions.expiresAt })
        .from(authSessions)
        .innerJoin(users, eq(users.id, authSessions.userId))
        .leftJoin(identityRetirements, eq(identityRetirements.userId, users.id))
        .where(
          and(
            inArray(authSessions.id, [...new Set(actors.map((actor) => actor.sessionId))]),
            eq(users.banned, false),
            isNull(users.deletedAt),
            isNull(identityRetirements.userId),
            sql`${authSessions.expiresAt} > clock_timestamp()`,
          ),
        );
      const memberships = await transaction
        .select({
          id: partyParticipants.id,
          userId: partyParticipants.userId,
          status: partyParticipants.status,
          controllerId: partyParticipants.controllerId,
          controllerGeneration: partyParticipants.controllerGeneration,
        })
        .from(partyParticipants)
        .where(and(eq(partyParticipants.partyId, authority.partyId), inArray(partyParticipants.userId, userIds)))
        .for('share');
      // Recheck the lease and expiry after all potentially blocking authorization reads.
      const checkedAt = await lockPartyAuthority(transaction, authority);
      const sessionsById = new Map(
        sessions
          .filter((session) => session.expiresAt.getTime() > checkedAt)
          .map((session) => [session.id, session.userId]),
      );
      const participantsById = new Map(memberships.map((participant) => [participant.id, participant]));
      const authorized = new Map<PartyCommandActor, PartyPublicationGrant>();
      for (const actor of actors) {
        if (!party || sessionsById.get(actor.sessionId) !== actor.userId) continue;
        if (actor.role === PartyRole.HOST) {
          if (party.hostId === actor.userId)
            authorized.set(actor, {
              canControl:
                party.controllerId === actor.controllerId && party.controllerGeneration === actor.controllerGeneration,
              controllerGeneration: party.controllerGeneration,
            });
          continue;
        }
        const participant = participantsById.get(actor.participantId);
        if (
          participant?.userId === actor.userId &&
          [PartyParticipantStatus.ADMITTED, PartyParticipantStatus.FINISHED].includes(participant.status)
        )
          authorized.set(actor, {
            canControl:
              participant.status === PartyParticipantStatus.ADMITTED &&
              participant.controllerId === actor.controllerId &&
              participant.controllerGeneration === actor.controllerGeneration,
            controllerGeneration: participant.controllerGeneration,
          });
      }
      enqueue(authorized);
    });
  }
}
