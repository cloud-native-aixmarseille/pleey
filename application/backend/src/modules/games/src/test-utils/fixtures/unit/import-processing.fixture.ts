import { createStartupCapabilitiesFixture } from '@pleey/backend-capabilities/testing';
import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import type { ProjectAccessService } from '@pleey/backend-workspaces/api';
import { Capability } from '@pleey/domain/capabilities';
import { GameType, PLAYABLE_CONTENT_DEFAULTS, QuizQuestionKind } from '@pleey/domain/game';
import { ProcessingStatus } from '@pleey/domain/processing';
import { vi } from 'vitest';
import { ImportSubmissionIdentifier } from '../../../application/imports/import-submission-identifier.js';
import type { ImportInputStore, ImportUploadSource } from '../../../application/imports/ports/import-input-store.js';
import type { ImportSubmissionStore } from '../../../application/imports/ports/import-submission-store.js';
import { GetImportSubmissionUseCase } from '../../../application/imports/use-cases/get-import-submission-use-case.js';
import { ProcessImportUseCase } from '../../../application/imports/use-cases/process-import-use-case.js';
import { SubmitImportUseCase } from '../../../application/imports/use-cases/submit-import-use-case.js';
import type { PredictionImportPromptMapper } from '../../../application/types/prediction/services/prediction-import-prompt-mapper.js';
import type { QuizImportQuestionMapper } from '../../../application/types/quiz/services/quiz-import-question-mapper.js';
import type { ImportSubmission } from '../../../domain/imports/entities/import-submission.js';
import { ImportSubmissionPolicy } from '../../../domain/imports/services/import-submission-policy.js';
import { createPlayableContentImportSourceMock } from '../../mock-factories/playable-content-import-source.mock-factory.js';

export class ImportProcessingFixture {
  readonly submission: ImportSubmission;
  readonly source = createPlayableContentImportSourceMock('questions.txt');
  readonly access = {
    assertCanManageProject: vi.fn<ProjectAccessService['assertCanManageProject']>().mockResolvedValue(undefined),
  };
  readonly question = {
    questionText: 'Question',
    type: QuizQuestionKind.Multiple,
    timeLimit: PLAYABLE_CONTENT_DEFAULTS.timeLimit,
    points: PLAYABLE_CONTENT_DEFAULTS.points,
    answers: [
      { id: null, text: 'Yes', position: 0, isCorrect: true },
      { id: null, text: 'No', position: 1, isCorrect: false },
    ],
  };
  readonly quizzes = { map: vi.fn<QuizImportQuestionMapper['map']>().mockResolvedValue([this.question]) };
  readonly predictions = { map: vi.fn<PredictionImportPromptMapper['map']>().mockResolvedValue([]) };
  readonly inputs = {
    stage: vi.fn<ImportInputStore['stage']>(),
    open: vi.fn<ImportInputStore['open']>().mockResolvedValue(this.source),
  };
  readonly store = {
    accept: vi.fn<ImportSubmissionStore['accept']>(),
    find: vi.fn<ImportSubmissionStore['find']>(),
    begin: vi.fn<ImportSubmissionStore['begin']>(),
    publish: vi.fn<ImportSubmissionStore['publish']>(),
    fail: vi.fn<ImportSubmissionStore['fail']>().mockResolvedValue(undefined),
  };
  readonly policy = new ImportSubmissionPolicy();
  constructor(overrides: Partial<ImportSubmission> = {}) {
    this.submission = {
      id: new ImportSubmissionIdentifier().parse(backendTestIdentifiers.game(1)),
      projectId: backendTestIdentifiers.project(1),
      userId: backendTestIdentifiers.user(1),
      gameType: GameType.Quiz,
      title: 'Import',
      description: null,
      fileName: 'questions.txt',
      input: { reference: 'staging/input', size: 10, sha256: 'input-digest', contentType: 'application/octet-stream' },
      status: ProcessingStatus.QUEUED,
      resultGameId: null,
      resultDefinitionId: null,
      failureCode: null,
      failureDetails: null,
      createdAt: new Date(0),
      completedAt: null,
      ...overrides,
    };
    this.store.begin.mockResolvedValue(this.submission);
    this.store.find.mockResolvedValue(this.submission);
    this.store.accept.mockResolvedValue(this.submission);
    this.store.publish.mockResolvedValue({ ...this.submission, status: ProcessingStatus.SUCCEEDED });
    this.inputs.stage.mockResolvedValue(this.submission.input);
  }
  process(maximumItems = 1000) {
    return new ProcessImportUseCase(
      this.store,
      this.inputs,
      this.quizzes as unknown as QuizImportQuestionMapper,
      this.predictions as unknown as PredictionImportPromptMapper,
      this.policy,
      { maximumBytes: 1024, maximumItems },
    );
  }
  submit(enabled = true) {
    return new SubmitImportUseCase(
      createStartupCapabilitiesFixture({ [Capability.IMPORTS]: enabled }),
      this.access as unknown as ProjectAccessService,
      this.inputs,
      this.store,
    );
  }
  inspect() {
    return new GetImportSubmissionUseCase(this.store, this.access as unknown as ProjectAccessService);
  }
  upload(): ImportUploadSource {
    return {
      fileName: this.submission.fileName,
      async *readChunks() {
        yield Buffer.from('content');
      },
    };
  }
}
