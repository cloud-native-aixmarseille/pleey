import { UseGuards } from '@nestjs/common';
import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import { RegenerateUserAvatarUseCase, UserIdentifier } from '@pleey/backend-identity/application';
import { GetUserGameHistoryUseCase } from '@pleey/backend-parties/application';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { RegisteredAccountGuard } from '../shared/guards/registered-account-guard.js';
import { AuthProfilePresenter } from '../shared/presenters/auth-profile-presenter.js';
import { AuthUserProfileType } from './types/auth-user-profile-type.js';
import { UserGameHistoryInput } from './types/user-game-history-input.js';
import { UserGameHistoryType } from './types/user-game-history-type.js';

@Resolver()
@UseGuards(RegisteredAccountGuard)
export class ProfileResolver {
  constructor(
    private readonly avatars: RegenerateUserAvatarUseCase,
    private readonly history: GetUserGameHistoryUseCase,
    private readonly presenter: AuthProfilePresenter,
    private readonly identifiers: UserIdentifier,
  ) {}

  @Query(() => UserGameHistoryType)
  myGameHistory(
    @Session() session: UserSession,
    @Args('input') input: UserGameHistoryInput,
  ): Promise<UserGameHistoryType> {
    return this.history.execute(this.identifiers.parse(session.user.id), input);
  }

  @Mutation(() => AuthUserProfileType)
  async regenerateAvatar(@Session() session: UserSession): Promise<AuthUserProfileType> {
    return this.presenter.presentUserProfile(
      await this.avatars.execute({ userId: session.user.id, sessionId: session.session.id }),
    );
  }
}
