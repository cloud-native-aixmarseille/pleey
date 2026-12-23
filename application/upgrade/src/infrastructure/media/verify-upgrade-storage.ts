import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { FileReference, type FileStorage } from '@pleey/backend-file-storage/contracts';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { ReleaseUpgradeErrorCode } from '../../domain/release-upgrade-error-code.js';

/** A bounded round trip proves required permissions before any installation writes. */
export async function verifyUpgradeStorage(storage: FileStorage, signal: AbortSignal): Promise<void> {
  const reference = new FileReference(`upgrade-probes/${randomUUID()}`);
  const content = Buffer.from('Pleey upgrade storage verification');
  try {
    await storage.create(reference, Readable.from([content]), {
      maximumBytes: content.length,
      contentType: 'application/octet-stream',
      signal,
    });
    const received: Buffer[] = [];
    let length = 0;
    for await (const chunk of storage.read(reference, { signal })) {
      length += chunk.byteLength;
      if (length > content.length)
        throw new OperationalError(ReleaseUpgradeErrorCode.UPGRADE_STORAGE_VERIFICATION_FAILED);
      received.push(Buffer.from(chunk));
    }
    if (!Buffer.concat(received).equals(content))
      throw new OperationalError(ReleaseUpgradeErrorCode.UPGRADE_STORAGE_VERIFICATION_FAILED);
  } finally {
    await storage.delete(reference);
  }
}
