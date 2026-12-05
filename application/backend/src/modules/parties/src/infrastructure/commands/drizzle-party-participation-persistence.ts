import { parties, partyParticipants } from '@pleey/backend-database/schema';
import { PartyCommandKind, PartyParticipantStatus, PartyRole } from '@pleey/domain/party';
import { and, eq, sql } from 'drizzle-orm';
import type {
  PartyParticipationCommand,
  PartyParticipationPersistence,
  PartyParticipationReceipt,
} from '../../application/shared/ports/party-participation-persistence.js';
import { PartyCommandNotAvailableError } from '../../domain/errors/party-command-not-available.error.js';
import { PartyDepartureReason } from '../../domain/player/party-departure-reason.js';
import { DrizzlePartyCommandBoundary, PartyCommandControl } from './drizzle-party-command-boundary.js';

export class DrizzlePartyParticipationPersistence implements PartyParticipationPersistence {
  constructor(private readonly commands: DrizzlePartyCommandBoundary) {}

  takeControl(input: PartyParticipationCommand, expectedGeneration: number) {
    return this.commands.execute<PartyParticipationReceipt, undefined>(
      input,
      ['control', expectedGeneration],
      async (transaction, { party, participant }) => {
        const current =
          input.actor.role === PartyRole.HOST ? party.hostControllerGeneration : participant?.controllerGeneration;
        if (
          current !== expectedGeneration ||
          expectedGeneration >= Number.MAX_SAFE_INTEGER ||
          (input.actor.role === PartyRole.PLAYER && !participant?.activePlayerClaim)
        ) {
          throw new PartyCommandNotAvailableError({ reason: 'controllerChanged' });
        }
        const next = current + 1;
        if (input.actor.role === PartyRole.HOST) {
          await transaction
            .update(parties)
            .set({ hostControllerId: input.actor.controllerId, hostControllerGeneration: next })
            .where(eq(parties.id, party.id));
        } else {
          if (!participant) throw new PartyCommandNotAvailableError({ reason: 'participantMissing' });
          await transaction
            .update(partyParticipants)
            .set({ controllerId: input.actor.controllerId, controllerGeneration: next })
            .where(eq(partyParticipants.id, participant.id));
        }
        return {
          receipt: {
            kind: PartyCommandKind.CONTROL,
            commandId: input.commandId,
            controllerGeneration: next,
            revision: party.revision + 1,
          },
          projection: undefined,
        };
      },
      undefined,
      PartyCommandControl.TAKEOVER,
    );
  }

  leave(input: PartyParticipationCommand) {
    return this.commands.execute<PartyParticipationReceipt, undefined>(
      input,
      ['leave'],
      async (transaction, { party, participant }) => {
        if (input.actor.role !== PartyRole.PLAYER || !participant?.activePlayerClaim)
          throw new PartyCommandNotAvailableError({ operation: 'drizzle-party-participation-persistence' });
        await transaction
          .update(partyParticipants)
          .set({
            status: PartyParticipantStatus.LEFT,
            departureReason: PartyDepartureReason.EXPLICIT_LEAVE,
            activePlayerClaim: false,
            controllerId: null,
            controllerGeneration: sql`${partyParticipants.controllerGeneration} + 1`,
            departedAt: sql`clock_timestamp()`,
          })
          .where(eq(partyParticipants.id, participant.id));
        return {
          receipt: { kind: PartyCommandKind.LEAVE, commandId: input.commandId, revision: party.revision + 1 },
          projection: undefined,
        };
      },
      undefined,
      PartyCommandControl.DEPARTURE_REPLAY,
    );
  }

  kick(input: PartyParticipationCommand, participantId: string) {
    return this.commands.execute<PartyParticipationReceipt, undefined>(
      input,
      ['kick', participantId],
      async (transaction, { party }) => {
        if (input.actor.role !== PartyRole.HOST)
          throw new PartyCommandNotAvailableError({ operation: 'drizzle-party-participation-persistence' });
        const [participant] = await transaction
          .select()
          .from(partyParticipants)
          .where(and(eq(partyParticipants.id, participantId), eq(partyParticipants.partyId, party.id)))
          .for('update');
        if (participant?.status !== PartyParticipantStatus.ADMITTED)
          throw new PartyCommandNotAvailableError({ operation: 'drizzle-party-participation-persistence' });
        await transaction
          .update(partyParticipants)
          .set({
            status: PartyParticipantStatus.KICKED,
            departureReason: PartyDepartureReason.HOST_KICK,
            activePlayerClaim: false,
            controllerId: null,
            controllerGeneration: sql`${partyParticipants.controllerGeneration} + 1`,
            departedAt: sql`clock_timestamp()`,
          })
          .where(eq(partyParticipants.id, participant.id));
        return {
          receipt: { kind: PartyCommandKind.KICK, commandId: input.commandId, revision: party.revision + 1 },
          projection: undefined,
        };
      },
    );
  }
}
