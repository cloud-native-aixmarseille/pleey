import { UseGuards } from '@nestjs/common';
import { Args, Query, Resolver } from '@nestjs/graphql';
import { FindPartyEntryUseCase } from '@pleey/backend-parties/application';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { PartyEntryLimitGuard } from './guards/party-entry-limit-guard.js';
import { FindPartyEntryInput } from './types/find-party-entry-input.js';
import { PartyEntryType } from './types/party-entry-type.js';

@Resolver()
export class PartyEntryResolver {
  constructor(private readonly findPartyEntry: FindPartyEntryUseCase) {}

  @Query(() => PartyEntryType)
  @UseGuards(PartyEntryLimitGuard)
  partyEntry(@Args('input') input: FindPartyEntryInput, @Session() session: UserSession): Promise<PartyEntryType> {
    return this.findPartyEntry.execute({
      pin: input.pin,
      identity: { userId: session.user.id, sessionId: session.session.id },
    });
  }
}
