import { Inject, ParseUUIDPipe, UnauthorizedException, UseGuards } from '@nestjs/common';
import { Args, Context, ID, Mutation, Query, Resolver } from '@nestjs/graphql';
import { type Capabilities, CapabilitiesProvider } from '@pleey/backend-capabilities/contracts';
import {
  CreateQuizFromImportUseCase,
  CreateQuizQuestionUseCase,
  CreateQuizUseCase,
  DeleteQuizQuestionUseCase,
  DeleteQuizUseCase,
  GameTypeIdentifier,
  GetQuizQuestionMediaAccessUseCase,
  GetQuizUseCase,
  ListQuizQuestionsUseCase,
  QuizQuestionIdentifier,
  QuizSelectableOptionIdentifier,
  UpdateQuizQuestionUseCase,
  UpdateQuizUseCase,
} from '@pleey/backend-games/application';
import { QUIZ_ERROR_DEFINITIONS, type Quiz, type QuizQuestion } from '@pleey/backend-games/domain';
import { createDomainError } from '@pleey/backend-primitives/errors';
import { ProjectIdentifier } from '@pleey/backend-workspaces/application';
import { Capability } from '@pleey/domain/capabilities';
import { IdentityErrorCode, QuizErrorCode } from '@pleey/domain/errors';
import { GameType } from '@pleey/domain/game';
import { type UserId } from '@pleey/domain/identity';
import { RegisteredAccountGuard } from '../../../../identity/shared/guards/registered-account-guard.js';
import { PaginationInput } from '../../../../shared/graphql/types/pagination-input.js';
import { PlayableContentUploadReader } from '../../shared/graphql/playable-content-upload-reader.js';
import { SelectableOptionInputMapper } from '../../shared/graphql/selectable-option-input-mapper.js';
import { QuizQuestionMediaUploadReader } from './quiz-question-media-upload-reader.js';
import {
  CreateQuizFromImportInput,
  CreateQuizInput,
  CreateQuizQuestionInput,
  UpdateQuizInput,
  UpdateQuizQuestionInput,
} from './types/quiz-inputs.js';
import { QuizQuestionListType } from './types/quiz-question-list-type.js';
import { QuizQuestionMediaType, QuizQuestionTypeObject, QuizType } from './types/quiz-types.js';

type GraphqlAuthContext = {
  req?: { user?: { id: UserId } };
  user?: { id: UserId };
};

@Resolver()
export class QuizManagementResolver {
  constructor(
    private readonly createQuizUseCase: CreateQuizUseCase,
    private readonly createQuizFromImportUseCase: CreateQuizFromImportUseCase,
    private readonly updateQuizUseCase: UpdateQuizUseCase,
    private readonly deleteQuizUseCase: DeleteQuizUseCase,
    private readonly getQuizUseCase: GetQuizUseCase,
    private readonly createQuizQuestionUseCase: CreateQuizQuestionUseCase,
    private readonly listQuizQuestionsUseCase: ListQuizQuestionsUseCase,
    private readonly updateQuizQuestionUseCase: UpdateQuizQuestionUseCase,
    private readonly deleteQuizQuestionUseCase: DeleteQuizQuestionUseCase,
    private readonly gameTypeIdentifier: GameTypeIdentifier,
    private readonly quizQuestionIdentifier: QuizQuestionIdentifier,
    private readonly quizSelectableOptionIdentifier: QuizSelectableOptionIdentifier,
    private readonly quizQuestionMediaUploadReader: QuizQuestionMediaUploadReader,
    private readonly playableContentUploadReader: PlayableContentUploadReader,
    private readonly selectableOptionInputMapper: SelectableOptionInputMapper,
    private readonly projectIdentifier: ProjectIdentifier,
    private readonly mediaAccess: GetQuizQuestionMediaAccessUseCase,
    @Inject(CapabilitiesProvider) private readonly capabilities: Capabilities,
  ) {}

  @Query(() => QuizType)
  @UseGuards(RegisteredAccountGuard)
  async quiz(
    @Args('quizId', { type: () => ID }) quizId: string,
    @Context() context: GraphqlAuthContext,
  ): Promise<QuizType> {
    const quiz = await this.getQuizUseCase.execute(this.gameTypeIdentifier.parse(quizId), this.resolveUserId(context));

    return this.mapQuiz(quiz);
  }

  @Mutation(() => QuizType)
  @UseGuards(RegisteredAccountGuard)
  async createQuiz(@Args('input') input: CreateQuizInput, @Context() context: GraphqlAuthContext): Promise<QuizType> {
    const quiz = await this.createQuizUseCase.execute(
      {
        projectId: this.projectIdentifier.parse(input.projectId),
        title: input.title,
        description: input.description ?? null,
      },
      this.resolveUserId(context),
    );

    return this.mapQuiz(quiz);
  }

  @Mutation(() => QuizType)
  @UseGuards(RegisteredAccountGuard)
  async createQuizFromImport(
    @Args('input') input: CreateQuizFromImportInput,
    @Context() context: GraphqlAuthContext,
  ): Promise<QuizType> {
    const source = await this.playableContentUploadReader.read(input.file);
    const quiz = await this.createQuizFromImportUseCase.execute(
      {
        projectId: this.projectIdentifier.parse(input.projectId),
        title: input.title,
        description: input.description ?? null,
        source,
      },
      this.resolveUserId(context),
    );

    return this.mapQuiz(quiz);
  }

  @Mutation(() => QuizType)
  @UseGuards(RegisteredAccountGuard)
  async updateQuiz(
    @Args('quizId', { type: () => ID }) quizId: string,
    @Args('input') input: UpdateQuizInput,
    @Context() context: GraphqlAuthContext,
  ): Promise<QuizType> {
    const quiz = await this.updateQuizUseCase.execute(
      {
        quizId: this.gameTypeIdentifier.parse(quizId),
        title: input.title,
        description: input.description ?? null,
      },
      this.resolveUserId(context),
    );

    return this.mapQuiz(quiz);
  }

  @Mutation(() => Boolean)
  @UseGuards(RegisteredAccountGuard)
  async deleteQuiz(
    @Args('quizId', { type: () => ID }) quizId: string,
    @Context() context: GraphqlAuthContext,
  ): Promise<boolean> {
    return this.deleteQuizUseCase.execute(this.gameTypeIdentifier.parse(quizId), this.resolveUserId(context));
  }

  @Query(() => QuizQuestionListType)
  @UseGuards(RegisteredAccountGuard)
  async quizQuestions(
    @Args('quizId', { type: () => ID }) quizId: string,
    @Context() context: GraphqlAuthContext,
    @Args('input') input: PaginationInput,
  ): Promise<QuizQuestionListType> {
    const userId = this.resolveUserId(context);
    const questions = await this.listQuizQuestionsUseCase.execute(this.gameTypeIdentifier.parse(quizId), userId, input);

    return {
      ...questions,
      items: await Promise.all(questions.items.map((question) => this.mapQuestion(question, userId))),
    };
  }

  @Mutation(() => QuizQuestionTypeObject)
  @UseGuards(RegisteredAccountGuard)
  async createQuizQuestion(
    @Args('input') input: CreateQuizQuestionInput,
    @Context() context: GraphqlAuthContext,
  ): Promise<QuizQuestionTypeObject> {
    const userId = this.resolveUserId(context);
    const question = await this.createQuizQuestionUseCase.execute(
      {
        quizId: this.gameTypeIdentifier.parse(input.quizId),
        position: input.position,
        questionText: input.questionText,
        type: input.type,
        timeLimit: input.timeLimit,
        points: input.points,
        answers: this.selectableOptionInputMapper.toDomainInputs(input.answers, this.quizSelectableOptionIdentifier),
        media: this.quizQuestionMediaUploadReader.sourceOptional(input.mediaFile) ?? null,
      },
      userId,
    );

    return this.mapQuestion(question, userId);
  }

  @Mutation(() => QuizQuestionTypeObject)
  @UseGuards(RegisteredAccountGuard)
  async updateQuizQuestion(
    @Args('questionId', { type: () => ID }) questionId: string,
    @Args('input') input: UpdateQuizQuestionInput,
    @Context() context: GraphqlAuthContext,
  ): Promise<QuizQuestionTypeObject> {
    const userId = this.resolveUserId(context);
    const question = await this.updateQuizQuestionUseCase.execute(
      {
        questionId: this.quizQuestionIdentifier.parse(questionId),
        position: input.position,
        questionText: input.questionText,
        type: input.type,
        timeLimit: input.timeLimit,
        points: input.points,
        answers: this.selectableOptionInputMapper.toDomainInputs(input.answers, this.quizSelectableOptionIdentifier),
        media: this.resolveQuestionMediaMutation(input),
      },
      userId,
    );

    return this.mapQuestion(question, userId);
  }

  @Mutation(() => Boolean)
  @UseGuards(RegisteredAccountGuard)
  async deleteQuizQuestion(
    @Args('questionId', { type: () => ID }) questionId: string,
    @Context() context: GraphqlAuthContext,
  ): Promise<boolean> {
    return this.deleteQuizQuestionUseCase.execute(
      this.quizQuestionIdentifier.parse(questionId),
      this.resolveUserId(context),
    );
  }

  @Query(() => QuizQuestionMediaType)
  @UseGuards(RegisteredAccountGuard)
  async quizQuestionMediaAccess(
    @Args('assetId', { type: () => ID }, new ParseUUIDPipe()) assetId: string,
    @Context() context: GraphqlAuthContext,
  ): Promise<QuizQuestionMediaType> {
    const grant = await this.mediaAccess.execute(assetId, this.resolveUserId(context));
    return { ...grant, expiresAt: new Date(grant.expiresAt) };
  }

  private mapQuiz(quiz: Quiz): QuizType {
    return {
      quizId: quiz.id,
      gameId: quiz.gameId,
      type: GameType.Quiz,
      title: quiz.title,
      description: quiz.description,
      createdAt: quiz.createdAt,
      questionCount: quiz.questionCount,
    };
  }

  private async mapQuestion(question: QuizQuestion, userId: UserId): Promise<QuizQuestionTypeObject> {
    const media =
      question.media && this.capabilities.isEnabled(Capability.MEDIA)
        ? await this.mediaAccess.execute(question.media.id, userId)
        : null;
    return {
      id: question.id,
      quizId: question.quizId,
      position: question.position,
      questionText: question.questionText,
      type: question.type,
      timeLimit: question.timeLimit,
      points: question.points,
      media: media ? { ...media, expiresAt: new Date(media.expiresAt) } : null,
      answers: question.answers.map((answer) => ({
        id: answer.id,
        text: answer.text,
        position: answer.position,
        isCorrect: answer.isCorrect,
      })),
    };
  }

  private resolveQuestionMediaMutation(input: UpdateQuizQuestionInput) {
    if (input.clearMedia === true && input.mediaFile) {
      throw createDomainError(QUIZ_ERROR_DEFINITIONS[QuizErrorCode.INVALID_QUESTION_MEDIA], {
        reason: 'conflictingMutationInstructions',
      });
    }

    if (input.clearMedia === true) {
      return null;
    }

    return this.quizQuestionMediaUploadReader.sourceOptional(input.mediaFile);
  }

  private resolveUserId(context: GraphqlAuthContext): UserId {
    const userId = context.req?.user?.id ?? context.user?.id;

    if (!userId) {
      throw new UnauthorizedException(IdentityErrorCode.UNAUTHORIZED);
    }

    return userId;
  }
}
