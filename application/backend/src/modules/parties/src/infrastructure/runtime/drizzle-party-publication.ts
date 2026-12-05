import type { Database } from '@pleey/backend-database/runtime';
import { parties, partyParticipants, users } from '@pleey/backend-database/schema';
import { DrizzleSessionAccess } from '@pleey/backend-identity/persistence';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { PartyPublication, PartyPublicationGrant } from '../../application/shared/ports/party-publication.js';
import type { PartyAuthority } from '../../domain/shared/entities/party-authority.js';
import type { PartyCommandActor } from '../../domain/shared/entities/party-command-actor.js';
import { PartyCommandPolicy } from '../../domain/shared/services/party-command-policy.js';
import { lockPartyAuthority } from '../ownership/lock-party-authority.js';

export class DrizzlePartyPublication implements PartyPublication {
  constructor(
    private readonly database: Database,
    private readonly policy: PartyCommandPolicy,
    private readonly sessionAccess: DrizzleSessionAccess,
  ) {}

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
          hostControllerId: parties.hostControllerId,
          hostControllerGeneration: parties.hostControllerGeneration,
        })
        .from(parties)
        .where(and(eq(parties.id, authority.partyId), isNull(parties.deletedAt)))
        .for('share');
      const sessions = await this.sessionAccess.read(
        transaction,
        actors.map((actor) => actor.sessionId),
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
      const sessionsById = sessions.currentUserIds(checkedAt);
      const participantsById = new Map(memberships.map((participant) => [participant.id, participant]));
      const authorized = new Map<PartyCommandActor, PartyPublicationGrant>();
      for (const actor of actors) {
        const participant = 'participantId' in actor ? participantsById.get(actor.participantId) : undefined;
        const grant = this.policy.publication(actor, party, participant, sessionsById.get(actor.sessionId));
        if (grant) authorized.set(actor, grant);
      }
      enqueue(authorized);
    });
  }
}
