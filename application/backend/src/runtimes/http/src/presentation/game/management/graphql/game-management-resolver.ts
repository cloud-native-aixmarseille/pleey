import { UnauthorizedException, UseGuards } from '@nestjs/common';
import { Args, Context, Query, Resolver } from '@nestjs/graphql';
import { ListProjectGamesUseCase } from '@pleey/backend-games/application';
import { ProjectIdentifier } from '@pleey/backend-workspaces/application';
import { IdentityErrorCode } from '@pleey/domain/errors';
import { type UserId } from '@pleey/domain/identity';
import { RegisteredAccountGuard } from '../../../identity/shared/guards/registered-account-guard.js';
import { ProjectGamesInput } from './types/project-games-input.js';
import { ProjectGamesType } from './types/project-games-type.js';

type GraphqlAuthContext = {
  req?: {
    user?: {
      id: UserId;
    };
  };
  user?: {
    id: UserId;
  };
};

@Resolver()
export class GameManagementResolver {
  constructor(
    private readonly listProjectGamesUseCase: ListProjectGamesUseCase,
    private readonly projectIdentifier: ProjectIdentifier,
  ) {}

  @Query(() => ProjectGamesType)
  @UseGuards(RegisteredAccountGuard)
  async projectGames(
    @Args('input') input: ProjectGamesInput,
    @Context() context: GraphqlAuthContext,
  ): Promise<ProjectGamesType> {
    const userId = this.resolveUserId(context);

    return this.listProjectGamesUseCase.execute(
      {
        ...input,
        projectId: this.projectIdentifier.parse(input.projectId),
      },
      userId,
    );
  }

  private resolveUserId(context: GraphqlAuthContext): UserId {
    const userId = context.req?.user?.id ?? context.user?.id;

    if (!userId) {
      throw new UnauthorizedException(IdentityErrorCode.UNAUTHORIZED);
    }

    return userId;
  }
}
