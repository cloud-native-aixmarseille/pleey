CREATE TABLE "media_processing_submissions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"purpose" text NOT NULL,
	"question_id" uuid,
	"file_name" text NOT NULL,
	"input_reference" text NOT NULL,
	"input_sha256" text NOT NULL,
	"semantic_fingerprint" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"result_asset_id" uuid,
	"failure_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "media_processing_submissions_status_check" CHECK ("media_processing_submissions"."status" IN ('queued', 'processing', 'succeeded', 'failed')),
	CONSTRAINT "media_processing_submissions_target_check" CHECK (("media_processing_submissions"."purpose" = 'question' AND "media_processing_submissions"."question_id" IS NOT NULL) OR ("media_processing_submissions"."purpose" = 'theme-asset' AND "media_processing_submissions"."question_id" IS NULL)),
	CONSTRAINT "media_processing_submissions_result_check" CHECK ("media_processing_submissions"."status" <> 'succeeded' OR "media_processing_submissions"."result_asset_id" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "theme_assets" ALTER COLUMN "media_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "media_processing_submission_id" uuid;--> statement-breakpoint
ALTER TABLE "theme_assets" ADD COLUMN "media_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "media_processing_submissions" ADD CONSTRAINT "media_processing_submissions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_processing_submissions" ADD CONSTRAINT "media_processing_submissions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_processing_submissions" ADD CONSTRAINT "media_processing_submissions_input_reference_staged_files_reference_fk" FOREIGN KEY ("input_reference") REFERENCES "public"."staged_files"("reference") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "media_processing_submissions_scope_idx" ON "media_processing_submissions" USING btree ("user_id","organization_id","created_at");--> statement-breakpoint
CREATE INDEX "media_processing_submissions_status_idx" ON "media_processing_submissions" USING btree ("status","created_at");--> statement-breakpoint
ALTER TABLE "theme_assets" ADD CONSTRAINT "theme_assets_media_asset_id_media_assets_id_fk" FOREIGN KEY ("media_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE restrict ON UPDATE no action;