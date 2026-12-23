import { once } from 'node:events';
import { organizations, parties, partyParticipants, questions } from '@pleey/backend-database/schema';
import { FileStorage } from '@pleey/backend-file-storage/contracts';
import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { GameErrorCode } from '@pleey/domain/errors';
import { PartyParticipantStatus, PartyRuntimePhase } from '@pleey/domain/party';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { HttpMediaFixture } from '../../../test-utils/fixtures/integration/http-media.fixture.js';

describe('MediaController', () => {
  it('cancels the underlying iterator when an authenticated browser disconnects mid-stream', async ({
    onTestFinished,
  }) => {
    // Arrange - a slow provider holds the remaining content while the browser cancels.
    const fixture = await HttpMediaFixture.open(process.env.PLEEY_TEST_DATABASE_URL);
    onTestFinished(() => fixture.close());
    const owner = await fixture.actor('stream-owner@example.test');
    const target = await fixture.question(owner.id);
    const id = backendTestIdentifiers.game(84);
    await fixture.submitQuestion(owner.api, id, target.question.id);
    const receipt = await fixture.publish(id);
    const storage = fixture.runtime.application.get(FileStorage);
    const nativeRead = storage.read.bind(storage);
    let closed = false;
    let aborted = false;
    const reading = vi.spyOn(storage, 'read').mockImplementation(async function* (reference, options) {
      try {
        for await (const chunk of nativeRead(reference, options)) {
          yield chunk.subarray(0, 1);
          if (!options?.signal) throw new Error('HTTP_STREAM_SIGNAL_MISSING');
          if (!options.signal.aborted) await once(options.signal, 'abort');
          aborted = options.signal.aborted;
          options.signal.throwIfAborted();
        }
      } finally {
        closed = true;
      }
    });
    onTestFinished(() => {
      reading.mockRestore();
    });
    await fixture.runtime.application.listen(0, '127.0.0.1');
    // Act
    const response = await fetch(`${await fixture.runtime.application.getUrl()}/api/media/${receipt.resultAssetId}`, {
      headers: { Cookie: owner.cookie },
      signal: AbortSignal.timeout(3000),
    });
    expect(response.status).toBe(200);
    const reader = response.body?.getReader();
    if (!reader) throw new Error('HTTP_STREAM_BODY_MISSING');
    await reader.read();
    await reader.cancel();
    reader.releaseLock();
    // Assert - cancellation reaches the storage port and closes its iterator.
    await expect.poll(() => ({ closed, aborted }), { timeout: 2000 }).toEqual({ closed: true, aborted: true });
  }, 15000);
  it('accepts a durable upload and enforces byte ranges, current authority and host-only played media', async ({
    onTestFinished,
  }) => {
    // Arrange - production NodeAdapter and authentication with actual storage/database transactions.
    const fixture = await HttpMediaFixture.open(process.env.PLEEY_TEST_DATABASE_URL);
    onTestFinished(() => fixture.close());
    const owner = await fixture.actor('media-owner@example.test');
    const target = await fixture.question(owner.id);
    const submissionId = backendTestIdentifiers.game(81);
    // Act - replay acceptance as if the first response was lost.
    for (let attempt = 0; attempt < 2; attempt++) {
      const accepted = await fixture.submitQuestion(owner.api, submissionId, target.question.id);
      expect(accepted.body.errors).toBeUndefined();
      expect(accepted.body.data.submitQuestionMedia).toEqual({
        id: submissionId,
        status: 'QUEUED',
        resultAssetId: null,
      });
    }
    const completed = await fixture.publish(submissionId);
    const url = `/api/media/${completed.resultAssetId}`;
    // Assert - real HTTP streaming; range behavior is not a mocked provider assertion.
    const body = await owner.api.get(url).expect(200);
    expect(body.body).toEqual(fixture.content);
    expect(body.headers['cache-control']).toBe('private, no-store');
    expect(body.headers['content-disposition']).toBe('inline');
    const partial = await owner.api.get(url).set('Range', 'bytes=2-5').expect(206);
    expect(partial.body).toEqual(fixture.content.subarray(2, 6));
    expect(partial.headers['content-range']).toBe(`bytes 2-5/${fixture.content.length}`);
    const tail = await owner.api.get(url).set('Range', 'bytes=-4').expect(206);
    expect(tail.body).toEqual(fixture.content.subarray(-4));
    await owner.api.get(url).set('Range', 'bytes=500-').expect(416);
    await owner.api.get(url).set('Range', 'bytes=broken').expect(400);
    const head = await owner.api.head(url).set('Range', 'bytes=2-5').expect(200);
    expect(head.headers['content-length']).toBe(String(fixture.content.length));
    expect(head.text).toBeUndefined();
    await request(fixture.runtime.application.getHttpServer()).get(url).expect(401);
    const outsider = await fixture.actor('media-outsider@example.test');
    await outsider.api.get(url).expect(404);
    if (!completed.resultAssetId) throw new Error('MEDIA_TEST_RESULT_MISSING');
    const party = await fixture.playedParty(target.game.id, owner.id, target.question.id, completed.resultAssetId);
    await fixture.database.delete(questions).where(eq(questions.id, target.question.id));
    await owner.api.get(url).expect(404);
    const playedUrl = `${url}?partyId=${party.id}`;
    await owner.api.get(playedUrl).expect(200);
    const denied = await outsider.api.get(playedUrl).expect(404);
    expect(denied.body.code ?? denied.body.errorCode).toBe(GameErrorCode.PARTY_NOT_FOUND);
    await fixture.database.update(parties).set({ phase: PartyRuntimePhase.LOBBY }).where(eq(parties.id, party.id));
    await owner.api.get(playedUrl).expect(404);
  }, 15000);
  it('serves private theme images to admitted guests and rejects unrelated or departed users', async ({
    onTestFinished,
  }) => {
    // Arrange - exercise the theme snapshot SQL with real guest authentication.
    const fixture = await HttpMediaFixture.open(process.env.PLEEY_TEST_DATABASE_URL);
    onTestFinished(() => fixture.close());
    const host = await fixture.actor('theme-host@example.test');
    const target = await fixture.question(host.id);
    const submissionId = backendTestIdentifiers.game(82);
    const accepted = await host.api
      .post('/graphql')
      .set('Origin', fixture.origin)
      .set('apollo-require-preflight', 'true')
      .field(
        'operations',
        JSON.stringify({
          query: 'mutation Theme($input: SubmitThemeAssetInput!) { submitThemeAsset(input: $input) { id } }',
          variables: { input: { submissionId, organizationId: target.organizationId, file: null } },
        }),
      )
      .field('map', JSON.stringify({ '0': ['variables.input.file'] }))
      .attach('0', Buffer.from('theme image'), { filename: 'logo.png', contentType: 'image/png' });
    expect(accepted.body.errors).toBeUndefined();
    const receipt = await fixture.publish(submissionId);
    if (!receipt.resultAssetId) throw new Error('MEDIA_TEST_RESULT_MISSING');
    const party = await fixture.playedParty(target.game.id, host.id, target.question.id, receipt.resultAssetId);
    await fixture.database
      .update(parties)
      .set({ themeDocument: { overrides: { assets: { logoAssetId: receipt.resultAssetId } } } })
      .where(eq(parties.id, party.id));
    const guest = await fixture.guest();
    const url = `/api/media/${receipt.resultAssetId}?scope=theme`;
    // Act + Assert - admission, rather than a registered account or a public object, grants access.
    await guest.api.get(url).expect(404);
    await fixture.database.insert(partyParticipants).values({ partyId: party.id, userId: guest.id });
    await guest.api.get(url).expect(200);
    await fixture.database
      .update(organizations)
      .set({ deletedAt: new Date() })
      .where(eq(organizations.id, target.organizationId));
    await guest.api.get(url).expect(200);
    for (const status of [PartyParticipantStatus.LEFT, PartyParticipantStatus.KICKED]) {
      await fixture.database
        .update(partyParticipants)
        .set({ status, activePlayerClaim: false })
        .where(eq(partyParticipants.userId, guest.id));
      await guest.api.get(url).expect(404);
    }
  }, 15000);
  it.skipIf(!process.env.FILE_STORAGE_TEST_S3_ENDPOINT)(
    'authorizes S3 redirects and serves conditional ranges without comparing incompatible provider ETags',
    async ({ onTestFinished }) => {
      // Arrange - the same HTTP route and permissions backed by an actual private object service.
      const fixture = await HttpMediaFixture.open(process.env.PLEEY_TEST_DATABASE_URL, {
        FILE_STORAGE_PROVIDER: 's3',
        FILE_STORAGE_S3_ENDPOINT: process.env.FILE_STORAGE_TEST_S3_ENDPOINT,
        FILE_STORAGE_S3_PUBLIC_ENDPOINT: process.env.FILE_STORAGE_TEST_S3_ENDPOINT,
        FILE_STORAGE_S3_REGION: 'us-east-1',
        FILE_STORAGE_S3_BUCKET: 'pleey-media',
        FILE_STORAGE_REQUIRE_HTTPS: 'false',
        FILE_STORAGE_S3_ACCESS_KEY_ID: 'pleey-media-dev',
        FILE_STORAGE_S3_SECRET_ACCESS_KEY: 'pleey-media-development-secret',
      });
      onTestFinished(() => fixture.close());
      const owner = await fixture.actor('s3-owner@example.test');
      const target = await fixture.question(owner.id);
      const id = backendTestIdentifiers.game(83);
      await fixture.submitQuestion(owner.api, id, target.question.id);
      const receipt = await fixture.publish(id);
      const path = `/api/media/${receipt.resultAssetId}`;
      // Act + Assert - GET grants preserve Range; HEAD and If-Range remain authorized application responses.
      const redirected = await owner.api.get(path).set('Range', 'bytes=1-3').expect(307);
      expect(redirected.headers['cache-control']).toBe('private, no-store');
      const content = await fetch(redirected.headers.location, { headers: { Range: 'bytes=1-3' } });
      expect(content.status).toBe(206);
      expect(Buffer.from(await content.arrayBuffer())).toEqual(fixture.content.subarray(1, 4));
      const head = await owner.api.head(path).expect(200);
      expect(head.headers.location).toBeUndefined();
      const ranged = await owner.api.get(path).set('Range', 'bytes=1-3').set('If-Range', head.headers.etag).expect(206);
      expect(ranged.body).toEqual(fixture.content.subarray(1, 4));
      const replaced = await owner.api.get(path).set('Range', 'bytes=1-3').set('If-Range', '"old"').expect(200);
      expect(replaced.body).toEqual(fixture.content);
      const anonymous = new URL(redirected.headers.location);
      anonymous.search = '';
      const denied = await fetch(anonymous);
      await denied.body?.cancel();
      expect(denied.status).toBe(403);
    },
    15000,
  );
});
