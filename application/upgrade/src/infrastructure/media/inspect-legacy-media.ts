import type { Database } from '@pleey/backend-database/runtime';
import { sql } from 'drizzle-orm';

/** Inspect supported source representations without requiring a current schema. */
export async function requiresMediaUpgrade(database: Database): Promise<boolean> {
  const columns = await database.execute<{ table_name: string; column_name: string }>(sql`
    SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND
      ((table_name = 'questions' AND column_name = 'question_media_id') OR
       (table_name = 'theme_assets' AND column_name = 'media_id') OR
       (table_name = 'parties' AND column_name = 'played_content'))`);
  for (const column of columns.rows) {
    const condition =
      column.table_name === 'parties'
        ? sql`jsonb_path_exists(played_content, '$.stages[*].media.legacyId')`
        : sql`${sql.identifier(column.column_name)} IS NOT NULL`;
    const result = await database.execute(
      sql`SELECT 1 FROM ${sql.identifier(column.table_name)} WHERE ${condition} LIMIT 1`,
    );
    if (result.rows.length) return true;
  }
  return false;
}
