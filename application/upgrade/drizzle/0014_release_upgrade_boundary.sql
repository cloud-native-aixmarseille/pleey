-- Conversion is an explicit upgrade step. Never retire an unconverted reference.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM questions WHERE question_media_id IS NOT NULL)
    OR EXISTS (SELECT 1 FROM theme_assets WHERE media_id IS NOT NULL)
    OR EXISTS (SELECT 1 FROM parties WHERE jsonb_path_exists(played_content, '$.stages[*].media.legacyId')) THEN
    RAISE EXCEPTION 'RELEASE_MEDIA_UPGRADE_INCOMPLETE';
  END IF;
END $$;
--> statement-breakpoint
CREATE TABLE "upgrade_party_contexts" (
	"party_id" uuid PRIMARY KEY NOT NULL,
	"context" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "questions" DROP CONSTRAINT "questions_question_media_id_fkey";
--> statement-breakpoint
ALTER TABLE "theme_assets" DROP CONSTRAINT "theme_assets_media_id_fkey";
--> statement-breakpoint
DROP INDEX "questions_question_media_id_key";--> statement-breakpoint
DROP INDEX "theme_assets_media_id_key";--> statement-breakpoint
ALTER TABLE "upgrade_party_contexts" ADD CONSTRAINT "upgrade_party_contexts_party_id_parties_id_fk" FOREIGN KEY ("party_id") REFERENCES "public"."parties"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Preserve opaque historical facts before removing them from the current party model.
INSERT INTO upgrade_party_contexts (party_id, context)
SELECT id, legacy_context FROM parties WHERE legacy_context IS NOT NULL;
--> statement-breakpoint
ALTER TABLE "parties" DROP COLUMN "legacy_context";--> statement-breakpoint
ALTER TABLE "questions" DROP COLUMN "question_media_id";--> statement-breakpoint
ALTER TABLE "theme_assets" DROP COLUMN "media_id";
