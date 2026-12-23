import { Injectable } from '@nestjs/common';
import type { Database, DatabaseTransaction } from '@pleey/backend-database/runtime';
import { themeAssets } from '@pleey/backend-database/schema';
import type { MediaAssetReferenceReader } from '@pleey/backend-media/persistence';
import { eq, exists, type SQL } from 'drizzle-orm';
@Injectable()
export class DrizzleThemeMediaReferences implements MediaAssetReferenceReader {
  exists(database: Database | DatabaseTransaction, assetId: SQL | string): SQL {
    return exists(
      database.select({ id: themeAssets.mediaAssetId }).from(themeAssets).where(eq(themeAssets.mediaAssetId, assetId)),
    );
  }
}
