import { Inject, Injectable } from '@nestjs/common';
import type { Database, DatabaseTransaction } from '@pleey/backend-database/runtime';
import { or, type SQL, sql } from 'drizzle-orm';

/** Owners supply SQL existence queries; media never interprets consumer tables or lifecycle states. */
export interface MediaAssetReferenceReader {
  exists(database: Database | DatabaseTransaction, assetId: SQL | string): SQL;
}
export const MediaAssetReferenceReaders = Symbol('MediaAssetReferenceReaders');
@Injectable()
export class MediaAssetReferences {
  constructor(@Inject(MediaAssetReferenceReaders) private readonly readers: readonly MediaAssetReferenceReader[]) {}
  exists(database: Database | DatabaseTransaction, assetId: SQL | string): SQL {
    return or(...this.readers.map((reader) => reader.exists(database, assetId))) ?? sql`false`;
  }
}
