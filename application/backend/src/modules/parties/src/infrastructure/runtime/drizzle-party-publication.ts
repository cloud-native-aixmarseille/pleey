import type { Database } from '@pleey/backend-database/runtime';
import { parties, partyParticipants, users } from '@pleey/backend-database/schema';
import { DrizzleSessionAccess } from '@pleey/backend-identity/persistence';
import { sql } from 'drizzle-orm';
import type { PartyPublication, PartyPublicationGrant } from '../../application/shared/ports/party-publication.js';
import type { PartyAuthority } from '../../domain/shared/entities/party-authority.js';
import type { PartyCommandActor } from '../../domain/shared/entities/party-command-actor.js';
import {
  type ParticipantControllerFacts,
  PartyCommandPolicy,
  type PartyControllerFacts,
} from '../../domain/shared/services/party-command-policy.js';
import { lockedPartyId, lockPartyAuthority } from '../ownership/lock-party-authority.js';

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
      await transaction.execute(sql`
        SELECT id FROM ${users} WHERE id = ANY(${sql.param(userIds)}::uuid[]) ORDER BY id FOR SHARE`);
      const {
        rows: [party],
      } = await transaction.execute<Pick<PartyControllerFacts, keyof PartyControllerFacts>>(sql`
        SELECT host_id AS "hostId", host_controller_id AS "hostControllerId",
          host_controller_generation::double precision AS "hostControllerGeneration"
        FROM ${parties} WHERE id = ${lockedPartyId(authority)} AND deleted_at IS NULL FOR SHARE`);
      // A stale generation can miss the ownership lock. Reject it before locking memberships.
      if (!party) await lockPartyAuthority(transaction, authority);
      const sessions = await this.sessionAccess.read(
        transaction,
        actors.map((actor) => actor.sessionId),
      );
      const { rows: memberships } = await transaction.execute<
        Pick<ParticipantControllerFacts, keyof ParticipantControllerFacts>
      >(sql`
        SELECT id, user_id AS "userId", status, controller_id AS "controllerId",
          controller_generation::double precision AS "controllerGeneration"
        FROM ${partyParticipants}
        WHERE party_id = ${authority.partyId} AND user_id = ANY(${sql.param(userIds)}::uuid[]) FOR SHARE`);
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
