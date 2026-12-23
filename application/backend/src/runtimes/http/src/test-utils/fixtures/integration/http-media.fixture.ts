import {
  games,
  parties,
  partyMediaAssets,
  projects,
  questions,
  quizzes,
  roundExecutions,
  stagedFiles,
} from '@pleey/backend-database/schema';
import { FileReference, FileStorage } from '@pleey/backend-file-storage/contracts';
import { FileStorageProvider } from '@pleey/backend-file-storage/infrastructure';
import { FileStorageFixture } from '@pleey/backend-file-storage/testing';
import {
  MediaProcessingFiles,
  MediaProcessingStore,
  MediaProcessingSubmissionIdentifier,
} from '@pleey/backend-media/application';
import { Capability } from '@pleey/domain/capabilities';
import { GameType, QuizQuestionKind } from '@pleey/domain/game';
import { DEFAULT_PARTY_SETTINGS, PartyRoundState, PartyRuntimePhase } from '@pleey/domain/party';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { HttpRuntimeFixture } from './http-runtime.fixture.js';

export class HttpMediaFixture {
  readonly runtime: HttpRuntimeFixture;
  readonly content = Buffer.from('published media fixture');
  private opened = false;
  private constructor(
    readonly files: FileStorageFixture,
    environment: NodeJS.ProcessEnv = {},
  ) {
    this.runtime = new HttpRuntimeFixture({
      capabilities: { [Capability.MEDIA]: true },
      environment: {
        FILE_STORAGE_PROVIDER: FileStorageProvider.FILESYSTEM,
        FILE_STORAGE_FILESYSTEM_ROOT: files.directory,
        ...environment,
      },
    });
  }
  get database() {
    return this.runtime.identity.database;
  }
  get origin() {
    return this.runtime.configuration.identity.authentication.publicOrigin;
  }
  async actor(email: string) {
    const api = request.agent(this.runtime.application.getHttpServer());
    const signed = await api
      .post('/api/auth/sign-up/email')
      .set('Origin', this.origin)
      .send({ email, password: 'Native-media-password-2026', name: email.split('@')[0] })
      .expect(200);
    const cookie = (signed.headers['set-cookie'] as unknown as string[]).map((value) => value.split(';')[0]).join('; ');
    return { api, id: signed.body.user.id as string, cookie };
  }
  async guest() {
    const api = request.agent(this.runtime.application.getHttpServer());
    const signed = await api.post('/api/auth/sign-in/anonymous').set('Origin', this.origin).send({}).expect(200);
    return { api, id: signed.body.user.id as string };
  }
  async question(userId: string) {
    const [project] = await this.database.select({ project: projects }).from(projects).limit(1);
    if (!project) throw new Error('MEDIA_TEST_PROJECT_MISSING');
    const [game] = await this.database
      .insert(games)
      .values({ projectId: project.project.id, type: GameType.Quiz, title: 'Media delivery' })
      .returning();
    const [quiz] = await this.database.insert(quizzes).values({ gameId: game.id }).returning();
    const [question] = await this.database
      .insert(questions)
      .values({ quizId: quiz.id, questionText: 'Private question', type: QuizQuestionKind.Multiple, position: 0 })
      .returning();
    return { game, question, userId, organizationId: project.project.organizationId };
  }
  async publish(submissionId: string) {
    const processorFiles = this.runtime.application.get(MediaProcessingFiles);
    const output = await processorFiles.prepareOutput(
      {
        content: this.content,
        mimeType: 'image/webp',
        extension: 'webp',
        width: 10,
        height: 10,
        durationSeconds: null,
      },
      new AbortController().signal,
      5 * 1024 * 1024,
    );
    const identifiers = this.runtime.application.get(MediaProcessingSubmissionIdentifier);
    return this.runtime.application.get(MediaProcessingStore).publish(identifiers.parse(submissionId), output);
  }
  submitQuestion(api: request.Agent, submissionId: string, questionId: string) {
    return api
      .post('/graphql')
      .set('Origin', this.origin)
      .set('apollo-require-preflight', 'true')
      .field(
        'operations',
        JSON.stringify({
          query:
            'mutation Media($input: SubmitQuestionMediaInput!) { submitQuestionMedia(input: $input) { id status resultAssetId } }',
          variables: { input: { submissionId, questionId, file: null } },
        }),
      )
      .field('map', JSON.stringify({ '0': ['variables.input.file'] }))
      .attach('0', Buffer.from('input for worker'), { filename: 'question.png', contentType: 'image/png' });
  }
  async playedParty(gameId: string, hostId: string, questionId: string, assetId: string) {
    const [party] = await this.database
      .insert(parties)
      .values({
        gameId,
        hostId,
        pin: '725391',
        settings: DEFAULT_PARTY_SETTINGS,
        themeDocument: {},
        phase: PartyRuntimePhase.STAGE,
        playedContent: {
          version: 1,
          gameType: GameType.Quiz,
          stages: [
            {
              id: questionId,
              stagePosition: 0,
              text: 'Private question',
              timeLimitSeconds: null,
              points: 100,
              actions: [],
              media: { id: assetId, mimeType: 'image/webp', uri: '' },
            },
          ],
        },
      })
      .returning();
    const [round] = await this.database
      .insert(roundExecutions)
      .values({ partyId: party.id, stageId: questionId, stagePosition: 0, state: PartyRoundState.OPEN })
      .returning();
    await this.database.update(parties).set({ currentRoundExecutionId: round.id }).where(eq(parties.id, party.id));
    await this.database.insert(partyMediaAssets).values({ partyId: party.id, mediaAssetId: assetId });
    return party;
  }
  static async open(serverUrl?: string, environment: NodeJS.ProcessEnv = {}) {
    const files = await FileStorageFixture.create();
    let fixture: HttpMediaFixture | undefined;
    try {
      fixture = new HttpMediaFixture(files, environment);
      await fixture.runtime.open(serverUrl);
      fixture.opened = true;
      return fixture;
    } catch (error) {
      if (fixture) await fixture.close();
      else await files.dispose();
      throw error;
    }
  }
  async close() {
    try {
      if (this.opened) {
        const storage = this.runtime.application.get(FileStorage);
        for (const { reference } of await this.database.select({ reference: stagedFiles.reference }).from(stagedFiles))
          await storage.delete(new FileReference(reference));
      }
    } finally {
      try {
        await this.runtime.close();
      } finally {
        await this.files.dispose();
      }
    }
  }
}
