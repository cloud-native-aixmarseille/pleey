import { FileStorageProvider } from '@pleey/backend-file-storage/infrastructure';
import { FileStorageFixture } from '@pleey/backend-file-storage/testing';
import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { Capability } from '@pleey/domain/capabilities';
import { GameType } from '@pleey/domain/game';
import { ImportSubmissionErrorCode } from '@pleey/domain/processing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HttpRuntimeFixture } from '../../../../../test-utils/fixtures/integration/http-runtime.fixture.js';

describe('Durable import HTTP acceptance', () => {
  let files: FileStorageFixture;
  let fixture: HttpRuntimeFixture;
  beforeAll(async () => {
    files = await FileStorageFixture.create();
    fixture = new HttpRuntimeFixture({
      capabilities: { [Capability.IMPORTS]: true },
      environment: {
        FILE_STORAGE_PROVIDER: FileStorageProvider.FILESYSTEM,
        FILE_STORAGE_FILESYSTEM_ROOT: files.directory,
        PLAYABLE_CONTENT_IMPORT_MAX_FILE_SIZE_BYTES: '1048576',
      },
    });
    await fixture.open(process.env.PLEEY_TEST_DATABASE_URL);
  });
  afterAll(async () => {
    try {
      await fixture?.close();
    } finally {
      await files?.dispose();
    }
  });

  it('accepts private input durably, reconciles a lost reply and protects the status query', async () => {
    // Arrange - production NodeAdapter, authentication, GraphQL upload, storage and native transaction.
    const api = request.agent(fixture.application.getHttpServer());
    const origin = fixture.configuration.identity.authentication.publicOrigin;
    await api
      .post('/api/auth/sign-up/email')
      .set('Origin', origin)
      .send({ email: 'importer@example.test', password: 'Native-import-password-2026', name: 'Importer' })
      .expect(200);
    const project = await fixture.identity.database.query.projects.findFirst();
    const submissionId = backendTestIdentifiers.game(71);
    const query =
      'mutation Submit($input: SubmitImportInput!) { submitImport(input: $input) { id status resultGameId } }';
    const input = { submissionId, projectId: project?.id, gameType: GameType.Quiz, title: 'Imported quiz', file: null };
    // Act + Assert - replay the same immutable input as if the first response had been lost.
    for (let attempt = 0; attempt < 2; attempt++) {
      const accepted = await api
        .post('/graphql')
        .set('Origin', origin)
        .set('apollo-require-preflight', 'true')
        .field('operations', JSON.stringify({ query, variables: { input } }))
        .field('map', JSON.stringify({ '0': ['variables.input.file'] }))
        .attach('0', Buffer.from('Prompt: Is this durable?\n- [x] Yes\n- [ ] No'), {
          filename: 'questions.txt',
          contentType: 'text/plain',
        });
      expect(accepted.body.errors).toBeUndefined();
      expect(accepted.body.data.submitImport).toEqual({ id: submissionId, status: 'QUEUED', resultGameId: null });
    }
    const statusQuery = {
      query: 'query Status($id: ID!) { importSubmission(submissionId: $id) { id status fileName } }',
      variables: { id: submissionId },
    };
    const status = await api.post('/graphql').set('Origin', origin).send(statusQuery);
    expect(status.body.errors).toBeUndefined();
    expect(status.body.data.importSubmission).toEqual({
      id: submissionId,
      status: 'QUEUED',
      fileName: 'questions.txt',
    });
    expect(await fixture.identity.database.query.importSubmissions.findMany()).toHaveLength(1);
    expect(await fixture.identity.database.query.games.findMany()).toHaveLength(0);

    const other = request.agent(fixture.application.getHttpServer());
    await other
      .post('/api/auth/sign-up/email')
      .set('Origin', origin)
      .send({ email: 'other-importer@example.test', password: 'Native-import-password-2026', name: 'Other' })
      .expect(200);
    const denied = await other.post('/graphql').set('Origin', origin).send(statusQuery);
    expect(denied.body.data).toBeNull();
    expect(denied.body.errors[0].extensions.code).toBe(ImportSubmissionErrorCode.NOT_FOUND);
  });
});
