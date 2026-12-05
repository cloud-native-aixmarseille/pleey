import { Injectable } from '@nestjs/common';
import type { Database, DatabaseTransaction } from '@pleey/backend-database/runtime';
import { questions } from '@pleey/backend-database/schema';
import type { MediaAssetReferenceReader } from '@pleey/backend-media/persistence';
import { eq, exists, type SQL } from 'drizzle-orm';
@Injectable()
export class DrizzleQuestionMediaReferences implements MediaAssetReferenceReader {
  exists(database: Database | DatabaseTransaction, assetId: SQL | string): SQL {
    return exists(
      database.select({ id: questions.mediaAssetId }).from(questions).where(eq(questions.mediaAssetId, assetId)),
    );
  }
}
