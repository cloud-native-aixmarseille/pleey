import { Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { authSessions, identityRetirements, parties, partyParticipants, users } from '@pleey/backend-database/schema';
import { PartyParticipantStatus, type PartyPin } from '@pleey/domain/party';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { PartyConnectionIdentity } from '../../application/player/ports/party-admission.js';
import type { PartyEntryReader } from '../../application/player/ports/party-entry-reader.js';
import { PartyIdentifier } from '../../application/shared/services/identifiers/party-identifier.js';

/** A bounded discovery read. Only authoritative admission can grant participation. */
@Injectable()
export class DrizzlePartyEntryReader implements PartyEntryReader {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    private readonly parties: PartyIdentifier,
  ) {}

  async find(pin: PartyPin, identity: PartyConnectionIdentity) {
    const [party] = await this.database
      .select({
        id: parties.id,
        hostId: parties.hostId,
        private: parties.isPrivate,
        participantStatus: partyParticipants.status,
      })
      .from(parties)
      .innerJoin(authSessions, and(eq(authSessions.id, identity.sessionId), eq(authSessions.userId, identity.userId)))
      .innerJoin(users, eq(users.id, authSessions.userId))
      .leftJoin(identityRetirements, eq(identityRetirements.userId, users.id))
      .leftJoin(
        partyParticipants,
        and(eq(partyParticipants.partyId, parties.id), eq(partyParticipants.userId, users.id)),
      )
      .where(
        and(
          eq(parties.pin, pin),
          isNull(parties.deletedAt),
          isNull(users.deletedAt),
          eq(users.banned, false),
          isNull(identityRetirements.userId),
          sql`${authSessions.expiresAt} > clock_timestamp()`,
        ),
      );
    if (!party) return null;
    return {
      partyId: this.parties.parse(party.id),
      pin,
      passwordRequired:
        party.private &&
        party.hostId !== identity.userId &&
        ![PartyParticipantStatus.ADMITTED, PartyParticipantStatus.FINISHED].some(
          (status) => status === party.participantStatus,
        ),
    };
  }
}
