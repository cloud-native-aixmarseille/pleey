import { pgTable, uuid } from 'drizzle-orm/pg-core';

/** Historical columns are accessible only until this release's data conversion completes. */
export const legacyQuestions = pgTable('questions', {
  id: uuid().primaryKey(),
  mediaId: uuid('question_media_id'),
});
export const legacyThemeAssets = pgTable('theme_assets', {
  id: uuid().primaryKey(),
  mediaId: uuid('media_id'),
});
