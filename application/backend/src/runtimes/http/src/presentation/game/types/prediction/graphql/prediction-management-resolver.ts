import { UnauthorizedException, UseGuards } from '@nestjs/common';
import { Args, Context, ID, Mutation, Query, Resolver } from '@nestjs/graphql';
import {
  CreatePredictionFromImportUseCase,
  CreatePredictionPromptUseCase,
  CreatePredictionUseCase,
  DeletePredictionPromptUseCase,
  DeletePredictionUseCase,
  GameTypeIdentifier,
  GetPredictionUseCase,
  ListPredictionPromptsUseCase,
  PredictionPromptIdentifier,
  PredictionSelectableOptionIdentifier,
  UpdatePredictionPromptUseCase,
  UpdatePredictionUseCase,
} from '@pleey/backend-games/application';
import { type Prediction, type PredictionPrompt } from '@pleey/backend-games/domain';
import { ProjectIdentifier } from '@pleey/backend-workspaces/application';
import { IdentityErrorCode } from '@pleey/domain/errors';
import { GameType } from '@pleey/domain/game';
import { type UserId } from '@pleey/domain/identity';
import { RegisteredAccountGuard } from '../../../../identity/shared/guards/registered-account-guard.js';
import { PaginationInput } from '../../../../shared/graphql/types/pagination-input.js';
import { PlayableContentUploadReader } from '../../shared/graphql/playable-content-upload-reader.js';
import { SelectableOptionInputMapper } from '../../shared/graphql/selectable-option-input-mapper.js';
import {
  CreatePredictionFromImportInput,
  CreatePredictionInput,
  CreatePredictionPromptInput,
  UpdatePredictionInput,
  UpdatePredictionPromptInput,
} from './types/prediction-inputs.js';
import { PredictionPromptListType } from './types/prediction-prompt-list-type.js';
import { PredictionPromptType, PredictionType } from './types/prediction-types.js';

type GraphqlAuthContext = {
  req?: { user?: { id: UserId } };
  user?: { id: UserId };
};

@Resolver()
export class PredictionManagementResolver {
  constructor(
    private readonly createPredictionUseCase: CreatePredictionUseCase,
    private readonly createPredictionFromImportUseCase: CreatePredictionFromImportUseCase,
    private readonly updatePredictionUseCase: UpdatePredictionUseCase,
    private readonly deletePredictionUseCase: DeletePredictionUseCase,
    private readonly getPredictionUseCase: GetPredictionUseCase,
    private readonly createPredictionPromptUseCase: CreatePredictionPromptUseCase,
    private readonly listPredictionPromptsUseCase: ListPredictionPromptsUseCase,
    private readonly updatePredictionPromptUseCase: UpdatePredictionPromptUseCase,
    private readonly deletePredictionPromptUseCase: DeletePredictionPromptUseCase,
    private readonly gameTypeIdentifier: GameTypeIdentifier,
    private readonly predictionPromptIdentifier: PredictionPromptIdentifier,
    private readonly predictionSelectableOptionIdentifier: PredictionSelectableOptionIdentifier,
    private readonly playableContentUploadReader: PlayableContentUploadReader,
    private readonly selectableOptionInputMapper: SelectableOptionInputMapper,
    private readonly projectIdentifier: ProjectIdentifier,
  ) {}

  @Query(() => PredictionType)
  @UseGuards(RegisteredAccountGuard)
  async prediction(
    @Args('predictionId', { type: () => ID }) predictionId: string,
    @Context() context: GraphqlAuthContext,
  ): Promise<PredictionType> {
    const prediction = await this.getPredictionUseCase.execute(
      this.gameTypeIdentifier.parse(predictionId),
      this.resolveUserId(context),
    );

    return this.mapPrediction(prediction);
  }

  @Mutation(() => PredictionType)
  @UseGuards(RegisteredAccountGuard)
  async createPrediction(
    @Args('input') input: CreatePredictionInput,
    @Context() context: GraphqlAuthContext,
  ): Promise<PredictionType> {
    const prediction = await this.createPredictionUseCase.execute(
      {
        projectId: this.projectIdentifier.parse(input.projectId),
        title: input.title,
        description: input.description ?? null,
      },
      this.resolveUserId(context),
    );

    return this.mapPrediction(prediction);
  }

  @Mutation(() => PredictionType)
  @UseGuards(RegisteredAccountGuard)
  async createPredictionFromImport(
    @Args('input') input: CreatePredictionFromImportInput,
    @Context() context: GraphqlAuthContext,
  ): Promise<PredictionType> {
    const source = await this.playableContentUploadReader.read(input.file);
    const prediction = await this.createPredictionFromImportUseCase.execute(
      {
        projectId: this.projectIdentifier.parse(input.projectId),
        title: input.title,
        description: input.description ?? null,
        source,
      },
      this.resolveUserId(context),
    );

    return this.mapPrediction(prediction);
  }

  @Mutation(() => PredictionType)
  @UseGuards(RegisteredAccountGuard)
  async updatePrediction(
    @Args('predictionId', { type: () => ID }) predictionId: string,
    @Args('input') input: UpdatePredictionInput,
    @Context() context: GraphqlAuthContext,
  ): Promise<PredictionType> {
    const prediction = await this.updatePredictionUseCase.execute(
      {
        predictionId: this.gameTypeIdentifier.parse(predictionId),
        title: input.title,
        description: input.description ?? null,
      },
      this.resolveUserId(context),
    );

    return this.mapPrediction(prediction);
  }

  @Mutation(() => Boolean)
  @UseGuards(RegisteredAccountGuard)
  async deletePrediction(
    @Args('predictionId', { type: () => ID }) predictionId: string,
    @Context() context: GraphqlAuthContext,
  ): Promise<boolean> {
    return this.deletePredictionUseCase.execute(
      this.gameTypeIdentifier.parse(predictionId),
      this.resolveUserId(context),
    );
  }

  @Query(() => PredictionPromptListType)
  @UseGuards(RegisteredAccountGuard)
  async predictionPrompts(
    @Args('predictionId', { type: () => ID }) predictionId: string,
    @Context() context: GraphqlAuthContext,
    @Args('input') input: PaginationInput,
  ): Promise<PredictionPromptListType> {
    const prompts = await this.listPredictionPromptsUseCase.execute(
      this.gameTypeIdentifier.parse(predictionId),
      this.resolveUserId(context),
      input,
    );

    return { ...prompts, items: prompts.items.map((prompt) => this.mapPrompt(prompt)) };
  }

  @Mutation(() => PredictionPromptType)
  @UseGuards(RegisteredAccountGuard)
  async createPredictionPrompt(
    @Args('input') input: CreatePredictionPromptInput,
    @Context() context: GraphqlAuthContext,
  ): Promise<PredictionPromptType> {
    const prompt = await this.createPredictionPromptUseCase.execute(
      {
        predictionId: this.gameTypeIdentifier.parse(input.predictionId),
        position: input.position,
        promptText: input.promptText,
        timeLimit: input.timeLimit,
        points: input.points,
        options: this.selectableOptionInputMapper.toDomainInputs(
          input.options,
          this.predictionSelectableOptionIdentifier,
        ),
      },
      this.resolveUserId(context),
    );

    return this.mapPrompt(prompt);
  }

  @Mutation(() => PredictionPromptType)
  @UseGuards(RegisteredAccountGuard)
  async updatePredictionPrompt(
    @Args('promptId', { type: () => ID }) promptId: string,
    @Args('input') input: UpdatePredictionPromptInput,
    @Context() context: GraphqlAuthContext,
  ): Promise<PredictionPromptType> {
    const prompt = await this.updatePredictionPromptUseCase.execute(
      {
        promptId: this.predictionPromptIdentifier.parse(promptId),
        position: input.position,
        promptText: input.promptText,
        timeLimit: input.timeLimit,
        points: input.points,
        options: this.selectableOptionInputMapper.toDomainInputs(
          input.options,
          this.predictionSelectableOptionIdentifier,
        ),
      },
      this.resolveUserId(context),
    );

    return this.mapPrompt(prompt);
  }

  @Mutation(() => Boolean)
  @UseGuards(RegisteredAccountGuard)
  async deletePredictionPrompt(
    @Args('promptId', { type: () => ID }) promptId: string,
    @Context() context: GraphqlAuthContext,
  ): Promise<boolean> {
    return this.deletePredictionPromptUseCase.execute(
      this.predictionPromptIdentifier.parse(promptId),
      this.resolveUserId(context),
    );
  }

  private mapPrediction(prediction: Prediction): PredictionType {
    return {
      predictionId: prediction.id,
      gameId: prediction.gameId,
      type: GameType.Prediction,
      title: prediction.title,
      description: prediction.description,
      createdAt: prediction.createdAt,
      promptCount: prediction.promptCount,
    };
  }

  private mapPrompt(prompt: PredictionPrompt): PredictionPromptType {
    return {
      id: prompt.id,
      predictionId: prompt.predictionId,
      position: prompt.position,
      promptText: prompt.promptText,
      timeLimit: prompt.timeLimit,
      points: prompt.points,
      options: prompt.options.map((option) => ({
        id: option.id,
        text: option.text,
        position: option.position,
        isCorrect: option.isCorrect,
      })),
    };
  }

  private resolveUserId(context: GraphqlAuthContext): UserId {
    const userId = context.req?.user?.id ?? context.user?.id;

    if (!userId) {
      throw new UnauthorizedException(IdentityErrorCode.UNAUTHORIZED);
    }

    return userId;
  }
}
