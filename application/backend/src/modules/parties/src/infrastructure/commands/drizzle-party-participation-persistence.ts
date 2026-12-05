import { parties, partyParticipants } from '@pleey/backend-database/schema';
import { PartyCommandKind, PartyRole } from '@pleey/domain/party';
import { and, eq, sql } from 'drizzle-orm';
import type {
  PartyParticipationCommand,
  PartyParticipationPersistence,
  PartyParticipationReceipt,
} from '../../application/shared/ports/party-participation-persistence.js';
import { PartyParticipationPolicy } from '../../domain/player/services/party-participation-policy.js';
import { PartyCommandControl } from '../../domain/shared/services/party-command-policy.js';
import { DrizzlePartyCommandBoundary } from './drizzle-party-command-boundary.js';

export class DrizzlePartyParticipationPersistence implements PartyParticipationPersistence {
  constructor(
    private readonly commands: DrizzlePartyCommandBoundary,
    private readonly policy: PartyParticipationPolicy,
  ) {}

  takeControl(input: PartyParticipationCommand, expectedGeneration: number) {
    return this.commands.execute<PartyParticipationReceipt, undefined>(
      input,
      ['control', expectedGeneration],
      async (transaction, { party, participant }) => {
        const decision = this.policy.takeControl(input.actor, party, participant, expectedGeneration);
        const next = decision.controllerGeneration;
        if (decision.role === PartyRole.HOST) {
          await transaction
            .update(parties)
            .set({ hostControllerId: input.actor.controllerId, hostControllerGeneration: next })
            .where(eq(parties.id, party.id));
        } else {
          await transaction
            .update(partyParticipants)
            .set({ controllerId: input.actor.controllerId, controllerGeneration: next })
            .where(eq(partyParticipants.id, decision.participantId));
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
        const decision = this.policy.leave(input.actor, participant);
        await transaction
          .update(partyParticipants)
          .set({
            ...decision.values,
            departedAt: sql`clock_timestamp()`,
          })
          .where(eq(partyParticipants.id, decision.participantId));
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
        const [participant] = await transaction
          .select()
          .from(partyParticipants)
          .where(and(eq(partyParticipants.id, participantId), eq(partyParticipants.partyId, party.id)))
          .for('update');
        const decision = this.policy.kick(input.actor, participant);
        await transaction
          .update(partyParticipants)
          .set({
            ...decision.values,
            departedAt: sql`clock_timestamp()`,
          })
          .where(eq(partyParticipants.id, decision.participantId));
        return {
          receipt: { kind: PartyCommandKind.KICK, commandId: input.commandId, revision: party.revision + 1 },
          projection: undefined,
        };
      },
    );
  }
}
