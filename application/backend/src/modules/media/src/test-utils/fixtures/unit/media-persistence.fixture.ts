import { randomUUID } from 'node:crypto';
import type { mediaAssets } from '@pleey/backend-database/schema';
import { DatabaseMediaAssetStatus } from '@pleey/backend-database/schema';

export function createMediaAssetRecordFixture(
  overrides: Partial<typeof mediaAssets.$inferInsert> = {},
): typeof mediaAssets.$inferInsert {
  const id = randomUUID();
  return {
    id,
    objectKey: `quiz/${id}.webp`,
    uri: `https://cdn.example.test/quiz/${id}.webp`,
    mimeType: 'image/webp',
    byteSize: 100,
    width: 100,
    height: 100,
    status: DatabaseMediaAssetStatus.PENDING,
    deleteAfter: new Date(Date.now() + 3600000),
    ...overrides,
  };
}
