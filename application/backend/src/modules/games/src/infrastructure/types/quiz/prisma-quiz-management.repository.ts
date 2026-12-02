import { Injectable } from '@nestjs/common';
import { PrismaService } from '@pleey/backend-database/runtime';
import { ProjectIdentifier } from '@pleey/backend-workspaces/api';
import type { GameId, GameTypeId } from '@pleey/domain/game';
import { GameType } from '@pleey/domain/game';
import { PartyStatus } from '@pleey/domain/party';
import { type ProjectId } from '@pleey/domain/project';
import { GameIdentifier } from '../../../application/shared/services/identifiers/game-identifier.js';
import { GameTypeIdentifier } from '../../../application/types/shared/services/game-type-identifier.js';
import { Quiz, type QuizId } from '../../../domain/types/quiz/entities/quiz.js';
import {
  QuizNotCreatedError,
  QuizNotUpdatedError,
} from '../../../domain/types/quiz/errors/quiz-management-repository.error.js';
import type {
  CreateQuizData,
  CreateQuizWithQuestionsData,
  QuizManagementRepository,
  UpdateQuizData,
} from '../../../domain/types/quiz/ports/quiz-management.repository.js';

const ACTIVE_PARTY_STATUSES = [PartyStatus.WAITING, PartyStatus.ACTIVE, PartyStatus.PAUSED];

interface PrismaQuizRecord {
  readonly id: string;
  readonly gameId: string;
  readonly projectId: string;
  readonly title: string;
  readonly description: string | null;
  readonly createdAt: Date;
  readonly questionCount: number;
}

interface QuizRecord {
  readonly id: QuizId;
  readonly gameId: GameId;
  readonly projectId: ProjectId;
  readonly title: string;
  readonly description: string | null;
  readonly createdAt: Date;
  readonly questionCount: number;
}

interface PrismaQuizSourceRecord {
  readonly id: string;
  readonly gameId: string;
  readonly game: {
    readonly projectId: string;
    readonly title: string;
    readonly description: string | null;
    readonly createdAt: Date;
  };
  readonly _count: {
    readonly questions: number;
  };
}

@Injectable()
export class PrismaQuizManagementRepository implements QuizManagementRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gameIdentifier: GameIdentifier,
    private readonly gameTypeIdentifier: GameTypeIdentifier,
    private readonly projectIdentifier: ProjectIdentifier,
  ) {}

  async create(data: CreateQuizData): Promise<Quiz> {
    const game = await this.prisma.game.create({
      data: {
        type: GameType.Quiz,
        title: data.title,
        description: data.description,
        projectId: data.projectId,
        quiz: {
          create: {},
        },
      },
      include: {
        quiz: {
          include: {
            _count: {
              select: { questions: true },
            },
            game: true,
          },
        },
      },
    });

    if (!game.quiz) {
      throw new QuizNotCreatedError({
        projectId: data.projectId,
        title: data.title,
      });
    }

    return this.toDomain(game.quiz);
  }

  async createWithQuestions(data: CreateQuizWithQuestionsData): Promise<Quiz> {
    const game = await this.prisma.game.create({
      data: {
        type: GameType.Quiz,
        title: data.title,
        description: data.description,
        projectId: data.projectId,
        quiz: {
          create: {
            questions: {
              create: data.questions.map((question, index) => ({
                position: index,
                questionText: question.questionText,
                type: question.type,
                timeLimit: question.timeLimit,
                points: question.points,
                answers: {
                  create: question.answers.map((answer) => ({
                    text: answer.text,
                    position: answer.position,
                    isCorrect: answer.isCorrect,
                  })),
                },
              })),
            },
          },
        },
      },
      include: {
        quiz: {
          include: {
            _count: {
              select: { questions: true },
            },
            game: true,
          },
        },
      },
    });

    if (!game.quiz) {
      throw new QuizNotCreatedError({
        projectId: data.projectId,
        questionCount: data.questions.length,
        title: data.title,
      });
    }

    return this.toDomain(game.quiz);
  }

  async findById(id: GameTypeId): Promise<Quiz | null> {
    const quiz = await this.prisma.quiz.findFirst({
      where: {
        id,
        deletedAt: null,
        game: {
          deletedAt: null,
        },
      },
      include: {
        game: true,
        _count: {
          select: { questions: { where: { deletedAt: null } } },
        },
      },
    });

    return quiz ? this.toDomain(quiz) : null;
  }

  async update(id: GameTypeId, data: UpdateQuizData): Promise<Quiz> {
    const quiz = await this.prisma.quiz.findUniqueOrThrow({ where: { id } });
    await this.prisma.game.update({
      where: { id: quiz.gameId },
      data: {
        title: data.title,
        description: data.description,
      },
    });

    const updated = await this.findById(id);
    if (!updated) {
      throw new QuizNotUpdatedError({
        gameId: quiz.gameId,
        quizId: id,
      });
    }

    return updated;
  }

  async delete(id: GameTypeId): Promise<void> {
    const deletedAt = new Date();
    const quiz = await this.prisma.quiz.findUniqueOrThrow({ where: { id } });

    await this.prisma.$transaction([
      this.prisma.quiz.update({ where: { id }, data: { deletedAt } }),
      this.prisma.game.update({ where: { id: quiz.gameId }, data: { deletedAt } }),
    ]);
  }

  async hasActiveParty(gameId: GameId): Promise<boolean> {
    const activePartyCount = await this.prisma.party.count({
      where: {
        gameId,
        deletedAt: null,
        status: { in: ACTIVE_PARTY_STATUSES },
      },
    });

    return activePartyCount > 0;
  }

  private toDomain(quiz: PrismaQuizSourceRecord): Quiz {
    const prismaRecord = this.toPrismaQuizRecord(quiz);
    const record = this.toQuizRecord(prismaRecord);

    return new Quiz(
      record.id,
      record.gameId,
      record.projectId,
      record.title,
      record.description,
      record.createdAt,
      record.questionCount,
    );
  }

  private toPrismaQuizRecord(quiz: PrismaQuizSourceRecord): PrismaQuizRecord {
    return {
      id: quiz.id,
      gameId: quiz.gameId,
      projectId: quiz.game.projectId,
      title: quiz.game.title,
      description: quiz.game.description,
      createdAt: quiz.game.createdAt,
      questionCount: quiz._count.questions,
    };
  }

  private toQuizRecord(quiz: PrismaQuizRecord): QuizRecord {
    return {
      id: this.gameTypeIdentifier.parse(quiz.id),
      gameId: this.gameIdentifier.parse(quiz.gameId),
      projectId: this.projectIdentifier.parse(quiz.projectId),
      title: quiz.title,
      description: quiz.description,
      createdAt: quiz.createdAt,
      questionCount: quiz.questionCount,
    };
  }
}
