DROP INDEX "prediction_prompts_prediction_id_position_key";--> statement-breakpoint
DROP INDEX "questions_quiz_id_position_key";--> statement-breakpoint
CREATE UNIQUE INDEX "prediction_prompts_prediction_id_position_key" ON "prediction_prompts" USING btree ("prediction_id","position") WHERE "prediction_prompts"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "questions_quiz_id_position_key" ON "questions" USING btree ("quiz_id","position") WHERE "questions"."deleted_at" IS NULL;