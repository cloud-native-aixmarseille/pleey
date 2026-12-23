import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
import type { predictionPrompts, questions } from '@pleey/backend-database/schema';
import { inArray, sql } from 'drizzle-orm';

/** Called under the owning game lock; two SQL writes preserve immediate unique indexes during reordering. */
export async function persistStageOrder(
  transaction: DatabaseTransaction,
  table: typeof questions | typeof predictionPrompts,
  orderedIds: readonly string[],
): Promise<void> {
  if (orderedIds.length === 0) return;
  const [range] = await transaction
    .select({ minimum: sql<number>`min(${table.position})`, maximum: sql<number>`max(${table.position})` })
    .from(table)
    .where(inArray(table.id, [...orderedIds]));
  const offset = Math.min(range.minimum, 0) - range.maximum - orderedIds.length - 1;
  // Every temporary position is below every old position. The second update targets the now-free final range.
  await transaction.execute(
    sql`UPDATE ${table} SET position = position + ${offset} WHERE ${inArray(table.id, [...orderedIds])}`,
  );
  const order = sql.join(
    orderedIds.map((id, position) => sql`(${id}::uuid, ${position}::integer)`),
    sql`, `,
  );
  await transaction.execute(
    sql`UPDATE ${table} SET position = ordering.position FROM (VALUES ${order}) AS ordering(id, position) WHERE ${table.id} = ordering.id`,
  );
}
