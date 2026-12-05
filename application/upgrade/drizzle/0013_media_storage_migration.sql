CREATE TABLE "media_storage_migrations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"source_media_id" uuid NOT NULL,
	"purpose" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"source_sha256" text,
	"failure_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "media_storage_migrations_status_check" CHECK ("media_storage_migrations"."status" IN ('queued', 'processing', 'succeeded', 'failed')),
	CONSTRAINT "media_storage_migrations_purpose_check" CHECK ("media_storage_migrations"."purpose" IN ('question', 'theme-asset'))
);
--> statement-breakpoint
CREATE INDEX "media_storage_migrations_status_id_idx" ON "media_storage_migrations" USING btree ("status","id");
--> statement-breakpoint
-- Preserve existing object-backed media under the common storage ledger before cleanup runs.
INSERT INTO staged_files (reference, state, size, content_type, expires_at)
SELECT object_key, 'retained', byte_size, mime_type, NULL FROM media_assets
ON CONFLICT (reference) DO NOTHING;
