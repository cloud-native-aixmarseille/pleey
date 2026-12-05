CREATE TABLE "import_submissions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"game_type" text NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"file_name" text NOT NULL,
	"input_reference" text NOT NULL,
	"input_sha256" text NOT NULL,
	"semantic_fingerprint" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"result_game_id" uuid,
	"result_definition_id" uuid,
	"failure_code" text,
	"failure_details" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "import_submissions_status_check" CHECK ("import_submissions"."status" IN ('queued', 'processing', 'succeeded', 'failed')),
	CONSTRAINT "import_submissions_game_type_check" CHECK ("import_submissions"."game_type" IN ('quiz', 'prediction')),
	CONSTRAINT "import_submissions_result_check" CHECK ("import_submissions"."status" <> 'succeeded' OR ("import_submissions"."result_game_id" IS NOT NULL AND "import_submissions"."result_definition_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "staged_files" (
	"reference" text PRIMARY KEY NOT NULL,
	"state" text DEFAULT 'staging' NOT NULL,
	"size" integer,
	"sha256" text,
	"content_type" text NOT NULL,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staged_files_state_check" CHECK ("staged_files"."state" IN ('staging', 'retained', 'deleting', 'deleted')),
	CONSTRAINT "staged_files_size_check" CHECK ("staged_files"."size" IS NULL OR "staged_files"."size" >= 0),
	CONSTRAINT "staged_files_retention_check" CHECK ("staged_files"."state" <> 'retained' OR "staged_files"."expires_at" IS NULL)
);
--> statement-breakpoint
ALTER TABLE "import_submissions" ADD CONSTRAINT "import_submissions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_submissions" ADD CONSTRAINT "import_submissions_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_submissions" ADD CONSTRAINT "import_submissions_input_reference_staged_files_reference_fk" FOREIGN KEY ("input_reference") REFERENCES "public"."staged_files"("reference") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_submissions" ADD CONSTRAINT "import_submissions_result_game_id_games_id_fk" FOREIGN KEY ("result_game_id") REFERENCES "public"."games"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "import_submissions_scope_idx" ON "import_submissions" USING btree ("user_id","project_id","created_at");--> statement-breakpoint
CREATE INDEX "import_submissions_status_idx" ON "import_submissions" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "staged_files_cleanup_idx" ON "staged_files" USING btree ("state","expires_at","reference");