import { UnauthorizedException, UseGuards } from '@nestjs/common';
import { Args, Context, Mutation, Query, Resolver } from '@nestjs/graphql';
import { GameIdentifier } from '@pleey/backend-games/application';
import { CreatePartyUseCase, ListPartiesUseCase } from '@pleey/backend-parties/application';
import { IdentityErrorCode } from '@pleey/domain/errors';
import { type UserId } from '@pleey/domain/identity';
import { RegisteredAccountGuard } from '../../../identity/shared/guards/registered-account-guard.js';
import { CreatePartyInput } from './types/create-party-input.js';
import { ListPartiesInput } from './types/list-parties-input.js';
import { PartyListType } from './types/party-list-type.js';
import { PartyType } from './types/party-type.js';

type GraphqlAuthContext = {
  req?: {
    session?: { session: { id: string } };
    user?: {
      id: UserId;
    };
  };
  user?: {
    id: UserId;
  };
};

@Resolver()
export class PartyManagementResolver {
  constructor(
    private readonly createPartyUseCase: CreatePartyUseCase,
    private readonly listPartiesUseCase: ListPartiesUseCase,
    private readonly gameIdentifier: GameIdentifier,
  ) {}

  @Mutation(() => PartyType)
  @UseGuards(RegisteredAccountGuard)
  async createParty(
    @Args('input') input: CreatePartyInput,
    @Context() context: GraphqlAuthContext,
  ): Promise<PartyType> {
    const userId = this.resolveUserId(context);
    const sessionId = context.req?.session?.session.id;
    if (!sessionId) throw new UnauthorizedException(IdentityErrorCode.UNAUTHORIZED);

    return this.createPartyUseCase.execute({
      sessionId,
      gameId: this.gameIdentifier.parse(input.gameId),
      hostUserId: userId,
      privatePartyPassword: input.privatePartyPassword,
      settingsOverride: input.settingsOverride,
      themeIdOverride: input.themeIdOverride,
    });
  }

  @Query(() => PartyListType)
  @UseGuards(RegisteredAccountGuard)
  async listParties(
    @Args('input', { nullable: true, type: () => ListPartiesInput })
    input: ListPartiesInput | undefined,
    @Context() context: GraphqlAuthContext,
  ): Promise<PartyListType> {
    const userId = this.resolveUserId(context);

    return this.listPartiesUseCase.execute({
      ...(input ?? {}),
      userId,
    });
  }

  private resolveUserId(context: GraphqlAuthContext): UserId {
    const userId = context.req?.user?.id ?? context.user?.id;

    if (!userId) {
      throw new UnauthorizedException(IdentityErrorCode.UNAUTHORIZED);
    }

    return userId;
  }
}
