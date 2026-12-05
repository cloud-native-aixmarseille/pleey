-- ADR 0030: never invent a replacement for positive durations below five seconds.
-- Abort the transaction so an administrator can audit and explicitly resolve those authored rows.
-- Party snapshots, round executions, answers and scores are deliberately unchanged.
DO $$
DECLARE invalid_questions bigint; invalid_prompts bigint;
BEGIN
  SELECT count(*) INTO invalid_questions FROM questions WHERE time_limit BETWEEN 1 AND 4;
  SELECT count(*) INTO invalid_prompts FROM prediction_prompts WHERE time_limit BETWEEN 1 AND 4;
  IF invalid_questions > 0 OR invalid_prompts > 0 THEN
    RAISE EXCEPTION 'Authored durations require review: % questions and % prediction prompts have durations of 1-4 seconds. Resolve these rows explicitly before retrying the migration.', invalid_questions, invalid_prompts;
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "prediction_prompts" ALTER COLUMN "time_limit" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "questions" ALTER COLUMN "time_limit" DROP NOT NULL;--> statement-breakpoint
UPDATE prediction_prompts SET time_limit = NULL WHERE time_limit <= 0;--> statement-breakpoint
UPDATE questions SET time_limit = NULL WHERE time_limit <= 0;--> statement-breakpoint
UPDATE prediction_prompts SET points = 0 WHERE points < 0;--> statement-breakpoint
UPDATE questions SET points = 0 WHERE points < 0;--> statement-breakpoint
ALTER TABLE "prediction_prompts" ADD CONSTRAINT "prediction_prompts_time_limit_check" CHECK ("prediction_prompts"."time_limit" IS NULL OR "prediction_prompts"."time_limit" >= 5);--> statement-breakpoint
ALTER TABLE "prediction_prompts" ADD CONSTRAINT "prediction_prompts_points_check" CHECK ("prediction_prompts"."points" >= 0);--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_time_limit_check" CHECK ("questions"."time_limit" IS NULL OR "questions"."time_limit" >= 5);--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_points_check" CHECK ("questions"."points" >= 0);
