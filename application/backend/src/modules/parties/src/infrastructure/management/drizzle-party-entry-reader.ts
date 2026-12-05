import { Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { parties, partyParticipants } from '@pleey/backend-database/schema';
import { DrizzleSessionAccess } from '@pleey/backend-identity/persistence';
import type { PartyPin } from '@pleey/domain/party';
import { and, eq, isNull } from 'drizzle-orm';
import type { PartyConnectionIdentity } from '../../application/player/ports/party-admission.js';
import type { PartyEntryReader } from '../../application/player/ports/party-entry-reader.js';
import { PartyIdentifier } from '../../application/shared/services/identifiers/party-identifier.js';
import { PartyAdmissionPolicy } from '../../domain/player/services/party-admission-policy.js';

/** A bounded discovery read. Only authoritative admission can grant participation. */
@Injectable()
export class DrizzlePartyEntryReader implements PartyEntryReader {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    private readonly parties: PartyIdentifier,
    private readonly admission: PartyAdmissionPolicy,
    private readonly sessionAccess: DrizzleSessionAccess,
  ) {}

  async find(pin: PartyPin, identity: PartyConnectionIdentity) {
    const sessions = await this.sessionAccess.read(this.database, [identity.sessionId]);
    if (!sessions.current(identity)) return null;
    const [party] = await this.database
      .select({
        id: parties.id,
        hostId: parties.hostId,
        private: parties.isPrivate,
        participantStatus: partyParticipants.status,
      })
      .from(parties)
      .leftJoin(
        partyParticipants,
        and(eq(partyParticipants.partyId, parties.id), eq(partyParticipants.userId, identity.userId)),
      )
      .where(and(eq(parties.pin, pin), isNull(parties.deletedAt)));
    if (!party) return null;
    return {
      partyId: this.parties.parse(party.id),
      pin,
      passwordRequired: this.admission.challenge({
        hostId: party.hostId,
        userId: identity.userId,
        isPrivate: party.private,
        passwordHash: null,
        participantStatus: party.participantStatus,
      }).passwordRequired,
    };
  }
}
