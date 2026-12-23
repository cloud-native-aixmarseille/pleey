import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { FileReadOperation } from '../contracts/file-storage.js';
import { FileStorageErrorCode } from '../contracts/file-storage-error.js';
import { FileReference } from '../contracts/value-objects/file-reference.js';
import { FileStorageFixture } from '../test-utils/file-storage.fixture.js';

// Real private S3 service, supplied by the isolated provider/deployment qualification job.
describe('OpenDalFileStorage', () => {
  it.skipIf(!process.env.FILE_STORAGE_TEST_S3_ENDPOINT)(
    'preserves private metadata, immutable publication and browser GET/HEAD/range delivery on S3',
    async ({ onTestFinished }) => {
      const endpoint = process.env.FILE_STORAGE_TEST_S3_ENDPOINT;
      if (!endpoint) throw new Error('Missing isolated S3 endpoint');
      const storage = await FileStorageFixture.s3(endpoint);
      const reference = new FileReference(`qualification/${randomUUID()}`);
      onTestFinished(() => storage.delete(reference));
      const source = Buffer.alloc(9 * 1024 * 1024, 97);
      const input = Readable.from([source.subarray(0, 8 * 1024 * 1024), source.subarray(8 * 1024 * 1024)]);

      const result = await storage.create(reference, input, { maximumBytes: source.length, contentType: 'text/plain' });
      const grant = await storage.grant(reference, FileReadOperation.CONTENT, 60);
      if (!grant) throw new Error('Expected object-storage grant');
      const response = await fetch(grant.url, { headers: { Range: 'bytes=1-7' } });

      expect(result.size).toBe(source.length);
      expect(response.status).toBe(206);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      expect(response.headers.get('content-type')).toBe('text/plain');
      expect(await response.text()).toBe('aaaaaaa');
      const headGrant = await storage.grant(reference, FileReadOperation.METADATA, 60);
      if (!headGrant) throw new Error('Expected object-storage metadata grant');
      const head = await fetch(headGrant.url, { method: 'HEAD' });
      expect(head.status).toBe(200);
      expect(head.headers.get('content-length')).toBe(String(source.length));
      const duplicate = Readable.from([Buffer.from('overwrite')]);
      await expect(
        storage.create(reference, duplicate, { maximumBytes: 100, contentType: 'text/plain' }),
      ).rejects.toThrow(FileStorageErrorCode.CONFLICT);
      const interruptedReference = new FileReference(`qualification/${randomUUID()}`);
      onTestFinished(() => storage.delete(interruptedReference));
      const oversized = Readable.from([source, Buffer.from('over limit')]);
      await expect(
        storage.create(interruptedReference, oversized, { maximumBytes: source.length, contentType: 'text/plain' }),
      ).rejects.toThrow(FileStorageErrorCode.LIMIT_EXCEEDED);
      expect(await storage.stat(interruptedReference)).toBeNull();
      const unsigned = new URL(grant.url);
      unsigned.search = '';
      const denied = await fetch(unsigned);
      await denied.body?.cancel();
      expect(denied.status).toBe(403);
      const shortGrant = await storage.grant(reference, FileReadOperation.CONTENT, 1);
      if (!shortGrant) throw new Error('Expected expiring object grant');
      await expect
        .poll(
          async () => {
            const expired = await fetch(shortGrant.url, { headers: { Range: 'bytes=0-1' } });
            await expired.body?.cancel();
            return expired.status;
          },
          { timeout: 3500, interval: 100 },
        )
        .toBe(403);
    },
  );
});
