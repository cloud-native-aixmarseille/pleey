-- Writers must be stopped before this coordinated cutover. Native Drizzle owns the transaction.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM parties WHERE lower(status) NOT IN ('waiting', 'ended')) THEN
    RAISE EXCEPTION 'PLEEY_MIGRATION_REQUIRES_FINISHED_PARTIES';
  END IF;
  IF EXISTS (SELECT 1 FROM users u LEFT JOIN user_authentications a ON a.user_id = u.id WHERE a.user_id IS NULL) THEN
    RAISE EXCEPTION 'PLEEY_MIGRATION_MISSING_ACCOUNT_PROVENANCE';
  END IF;
  IF EXISTS (SELECT 1 FROM scores WHERE user_id IS NOT NULL AND guest_id IS NOT NULL) THEN
    RAISE EXCEPTION 'PLEEY_MIGRATION_AMBIGUOUS_SCORE_OWNER';
  END IF;
END $$;
--> statement-breakpoint
CREATE TABLE "auth_accounts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp (3) with time zone,
	"refresh_token_expires_at" timestamp (3) with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "auth_rate_limits" (
	"id" uuid PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"count" integer NOT NULL,
	"last_request" bigint NOT NULL,
	CONSTRAINT "auth_rate_limits_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "auth_sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" uuid NOT NULL,
	"impersonated_by" text,
	CONSTRAINT "auth_sessions_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "auth_verifications" (
	"id" uuid PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "identity_retirements" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"operation_id" uuid NOT NULL,
	"generation" bigint DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "identity_retirements_operation_id_unique" UNIQUE("operation_id")
);
--> statement-breakpoint
CREATE TABLE "identity_transfers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"source_identity_id" uuid NOT NULL,
	"source_user_id" uuid,
	"source_session_id" uuid NOT NULL,
	"target_user_id" uuid,
	"target_session_id" uuid,
	"participant_id" uuid,
	"state" text DEFAULT 'PREPARED' NOT NULL,
	"generation" bigint DEFAULT 1 NOT NULL,
	"consent" jsonb,
	"committed_effects" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"verified_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"terminal_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "installation_state" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"data_ready" boolean DEFAULT false NOT NULL,
	"administrator_revision" bigint DEFAULT 0 NOT NULL,
	"authority_epoch" uuid NOT NULL,
	CONSTRAINT "installation_state_singleton" CHECK ("installation_state"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "mail_deliveries" (
	"id" uuid PRIMARY KEY NOT NULL,
	"verification_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"recipient" text NOT NULL,
	"locale" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"delivered_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "party_command_receipts" (
	"party_id" uuid NOT NULL,
	"actor_scope" text NOT NULL,
	"command_id" uuid NOT NULL,
	"payload_hash" text NOT NULL,
	"outcome" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "party_command_receipts_party_id_actor_scope_command_id_pk" PRIMARY KEY("party_id","actor_scope","command_id")
);
--> statement-breakpoint
CREATE TABLE "party_ownership" (
	"party_id" uuid PRIMARY KEY NOT NULL,
	"worker_instance_id" uuid,
	"lease_token" text,
	"generation" bigint DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "party_participants" (
	"id" uuid PRIMARY KEY NOT NULL,
	"party_id" uuid NOT NULL,
	"user_id" uuid,
	"display_name" text,
	"avatar_seed" text,
	"original_identity" jsonb,
	"status" text DEFAULT 'ADMITTED' NOT NULL,
	"departure_reason" text,
	"active_player_claim" boolean DEFAULT true NOT NULL,
	"controller_id" text,
	"controller_generation" bigint DEFAULT 0 NOT NULL,
	"admitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"departed_at" timestamp with time zone,
	CONSTRAINT "party_participants_status_check" CHECK ("party_participants"."status" IN ('ADMITTED', 'LEFT', 'KICKED', 'FINISHED')),
	CONSTRAINT "party_participants_active_owner_check" CHECK (NOT "party_participants"."active_player_claim" OR ("party_participants"."user_id" IS NOT NULL AND "party_participants"."status" = 'ADMITTED'))
);
--> statement-breakpoint
CREATE TABLE "round_executions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"party_id" uuid NOT NULL,
	"stage_id" uuid NOT NULL,
	"stage_position" integer NOT NULL,
	"state" text NOT NULL,
	"reading_ends_at" timestamp with time zone,
	"opened_at" timestamp with time zone,
	"closes_at" timestamp with time zone,
	"remaining_ms" integer,
	"closed_at" timestamp with time zone,
	"interrupted_at" timestamp with time zone,
	"scoring_excluded" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "round_executions_state_check" CHECK ("round_executions"."state" IN ('READING', 'OPEN', 'CLOSED', 'INTERRUPTED')),
	CONSTRAINT "round_executions_remaining_check" CHECK ("round_executions"."remaining_ms" IS NULL OR "round_executions"."remaining_ms" >= 0)
);
--> statement-breakpoint
ALTER TABLE "scores" DROP CONSTRAINT "scores_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "scores" DROP CONSTRAINT "scores_guest_id_fkey";
--> statement-breakpoint
ALTER TABLE "games" ALTER COLUMN "created_at" SET DATA TYPE timestamp (3) with time zone USING "created_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "games" ALTER COLUMN "created_at" SET DEFAULT CURRENT_TIMESTAMP;
--> statement-breakpoint
ALTER TABLE "games" ALTER COLUMN "updated_at" SET DATA TYPE timestamp (3) with time zone USING "updated_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "games" ALTER COLUMN "deleted_at" SET DATA TYPE timestamp (3) with time zone USING "deleted_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "media" ALTER COLUMN "created_at" SET DATA TYPE timestamp (3) with time zone USING "created_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "media" ALTER COLUMN "created_at" SET DEFAULT CURRENT_TIMESTAMP;
--> statement-breakpoint
ALTER TABLE "media" ALTER COLUMN "updated_at" SET DATA TYPE timestamp (3) with time zone USING "updated_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "media" ALTER COLUMN "deleted_at" SET DATA TYPE timestamp (3) with time zone USING "deleted_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "media_assets" ALTER COLUMN "delete_after" SET DATA TYPE timestamp (3) with time zone USING "delete_after" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "media_assets" ALTER COLUMN "created_at" SET DATA TYPE timestamp (3) with time zone USING "created_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "media_assets" ALTER COLUMN "created_at" SET DEFAULT CURRENT_TIMESTAMP;
--> statement-breakpoint
ALTER TABLE "organization_members" ALTER COLUMN "created_at" SET DATA TYPE timestamp (3) with time zone USING "created_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "organization_members" ALTER COLUMN "created_at" SET DEFAULT CURRENT_TIMESTAMP;
--> statement-breakpoint
ALTER TABLE "organization_members" ALTER COLUMN "joined_at" SET DATA TYPE timestamp (3) with time zone USING "joined_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "organization_members" ALTER COLUMN "joined_at" SET DEFAULT CURRENT_TIMESTAMP;
--> statement-breakpoint
ALTER TABLE "organization_members" ALTER COLUMN "updated_at" SET DATA TYPE timestamp (3) with time zone USING "updated_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "organization_members" ALTER COLUMN "deleted_at" SET DATA TYPE timestamp (3) with time zone USING "deleted_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "organizations" ALTER COLUMN "created_at" SET DATA TYPE timestamp (3) with time zone USING "created_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "organizations" ALTER COLUMN "created_at" SET DEFAULT CURRENT_TIMESTAMP;
--> statement-breakpoint
ALTER TABLE "organizations" ALTER COLUMN "updated_at" SET DATA TYPE timestamp (3) with time zone USING "updated_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "organizations" ALTER COLUMN "deleted_at" SET DATA TYPE timestamp (3) with time zone USING "deleted_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "parties" ALTER COLUMN "created_at" SET DATA TYPE timestamp (3) with time zone USING "created_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "parties" ALTER COLUMN "created_at" SET DEFAULT CURRENT_TIMESTAMP;
--> statement-breakpoint
ALTER TABLE "parties" ALTER COLUMN "updated_at" SET DATA TYPE timestamp (3) with time zone USING "updated_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "parties" ALTER COLUMN "deleted_at" SET DATA TYPE timestamp (3) with time zone USING "deleted_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "prediction_options" ALTER COLUMN "created_at" SET DATA TYPE timestamp (3) with time zone USING "created_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "prediction_options" ALTER COLUMN "created_at" SET DEFAULT CURRENT_TIMESTAMP;
--> statement-breakpoint
ALTER TABLE "prediction_options" ALTER COLUMN "updated_at" SET DATA TYPE timestamp (3) with time zone USING "updated_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "prediction_options" ALTER COLUMN "deleted_at" SET DATA TYPE timestamp (3) with time zone USING "deleted_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "prediction_prompts" ALTER COLUMN "created_at" SET DATA TYPE timestamp (3) with time zone USING "created_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "prediction_prompts" ALTER COLUMN "created_at" SET DEFAULT CURRENT_TIMESTAMP;
--> statement-breakpoint
ALTER TABLE "prediction_prompts" ALTER COLUMN "updated_at" SET DATA TYPE timestamp (3) with time zone USING "updated_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "prediction_prompts" ALTER COLUMN "deleted_at" SET DATA TYPE timestamp (3) with time zone USING "deleted_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "predictions" ALTER COLUMN "created_at" SET DATA TYPE timestamp (3) with time zone USING "created_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "predictions" ALTER COLUMN "created_at" SET DEFAULT CURRENT_TIMESTAMP;
--> statement-breakpoint
ALTER TABLE "predictions" ALTER COLUMN "updated_at" SET DATA TYPE timestamp (3) with time zone USING "updated_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "predictions" ALTER COLUMN "deleted_at" SET DATA TYPE timestamp (3) with time zone USING "deleted_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "projects" ALTER COLUMN "created_at" SET DATA TYPE timestamp (3) with time zone USING "created_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "projects" ALTER COLUMN "created_at" SET DEFAULT CURRENT_TIMESTAMP;
--> statement-breakpoint
ALTER TABLE "projects" ALTER COLUMN "updated_at" SET DATA TYPE timestamp (3) with time zone USING "updated_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "projects" ALTER COLUMN "deleted_at" SET DATA TYPE timestamp (3) with time zone USING "deleted_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "question_answers" ALTER COLUMN "created_at" SET DATA TYPE timestamp (3) with time zone USING "created_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "question_answers" ALTER COLUMN "created_at" SET DEFAULT CURRENT_TIMESTAMP;
--> statement-breakpoint
ALTER TABLE "question_answers" ALTER COLUMN "updated_at" SET DATA TYPE timestamp (3) with time zone USING "updated_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "question_answers" ALTER COLUMN "deleted_at" SET DATA TYPE timestamp (3) with time zone USING "deleted_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "questions" ALTER COLUMN "created_at" SET DATA TYPE timestamp (3) with time zone USING "created_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "questions" ALTER COLUMN "created_at" SET DEFAULT CURRENT_TIMESTAMP;
--> statement-breakpoint
ALTER TABLE "questions" ALTER COLUMN "updated_at" SET DATA TYPE timestamp (3) with time zone USING "updated_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "questions" ALTER COLUMN "deleted_at" SET DATA TYPE timestamp (3) with time zone USING "deleted_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "quizzes" ALTER COLUMN "created_at" SET DATA TYPE timestamp (3) with time zone USING "created_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "quizzes" ALTER COLUMN "created_at" SET DEFAULT CURRENT_TIMESTAMP;
--> statement-breakpoint
ALTER TABLE "quizzes" ALTER COLUMN "updated_at" SET DATA TYPE timestamp (3) with time zone USING "updated_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "quizzes" ALTER COLUMN "deleted_at" SET DATA TYPE timestamp (3) with time zone USING "deleted_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "scores" ALTER COLUMN "created_at" SET DATA TYPE timestamp (3) with time zone USING "created_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "scores" ALTER COLUMN "created_at" SET DEFAULT CURRENT_TIMESTAMP;
--> statement-breakpoint
ALTER TABLE "scores" ALTER COLUMN "updated_at" SET DATA TYPE timestamp (3) with time zone USING "updated_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "scores" ALTER COLUMN "deleted_at" SET DATA TYPE timestamp (3) with time zone USING "deleted_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "theme_assets" ALTER COLUMN "created_at" SET DATA TYPE timestamp (3) with time zone USING "created_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "theme_assets" ALTER COLUMN "created_at" SET DEFAULT CURRENT_TIMESTAMP;
--> statement-breakpoint
ALTER TABLE "themes" ALTER COLUMN "created_at" SET DATA TYPE timestamp (3) with time zone USING "created_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "themes" ALTER COLUMN "created_at" SET DEFAULT CURRENT_TIMESTAMP;
--> statement-breakpoint
ALTER TABLE "themes" ALTER COLUMN "updated_at" SET DATA TYPE timestamp (3) with time zone USING "updated_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "created_at" SET DATA TYPE timestamp (3) with time zone USING "created_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "created_at" SET DEFAULT CURRENT_TIMESTAMP;
--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "updated_at" SET DATA TYPE timestamp (3) with time zone USING "updated_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "deleted_at" SET DATA TYPE timestamp (3) with time zone USING "deleted_at" AT TIME ZONE 'UTC';
--> statement-breakpoint
ALTER TABLE "parties" RENAME COLUMN "context" TO "legacy_context";
--> statement-breakpoint
ALTER TABLE "parties" ADD COLUMN "played_content" jsonb;
--> statement-breakpoint
ALTER TABLE "parties" ADD COLUMN "phase" text DEFAULT 'lobby' NOT NULL;
--> statement-breakpoint
ALTER TABLE "parties" ADD COLUMN "current_round_execution_id" uuid;
--> statement-breakpoint
ALTER TABLE "parties" ADD COLUMN "host_controller_id" text;
--> statement-breakpoint
ALTER TABLE "parties" ADD COLUMN "host_controller_generation" bigint DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "parties" ADD COLUMN "is_private" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "parties" ADD COLUMN "password_reset_required" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "parties" ADD COLUMN "ended_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "parties" ADD COLUMN "revision" bigint DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "scores" ADD COLUMN "participant_id" uuid;
--> statement-breakpoint
ALTER TABLE "scores" ADD COLUMN "round_execution_id" uuid;
--> statement-breakpoint
ALTER TABLE "scores" ADD COLUMN "selected_action_id" uuid;
--> statement-breakpoint
ALTER TABLE "scores" ADD COLUMN "outcome" text DEFAULT 'unavailable' NOT NULL;
--> statement-breakpoint
ALTER TABLE "scores" ADD COLUMN "scoring_facts" jsonb;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "email" text;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "email_verified" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "image" text;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "is_anonymous" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "role" text DEFAULT 'user' NOT NULL;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "banned" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "ban_reason" text;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "ban_expires" timestamp with time zone;
--> statement-breakpoint
-- Keep registered IDs and unverified mailbox claims. Do not copy bcrypt credentials or sessions.
UPDATE users u SET email = lower(trim(a.email)), banned = (u.deleted_at IS NOT NULL)
FROM user_authentications a WHERE a.user_id = u.id;
--> statement-breakpoint
ALTER TABLE users ALTER COLUMN email SET NOT NULL;
--> statement-breakpoint
-- A null credential cannot authenticate. The migration role fills each with an unexposed
-- native Better Auth hash before it commits the application's data-ready marker.
INSERT INTO auth_accounts (id, account_id, provider_id, user_id, password, created_at, updated_at)
SELECT u.id, u.id::text, 'credential', u.id, NULL, u.created_at, u.updated_at FROM users u;
--> statement-breakpoint
UPDATE parties SET is_private = (password_hash IS NOT NULL),
  password_reset_required = (password_hash IS NOT NULL), password_hash = NULL,
  status = lower(status), phase = CASE WHEN lower(status) = 'ended' THEN 'ended' ELSE 'lobby' END;
--> statement-breakpoint
-- Historical display data and score IDs survive independently of authentication.
WITH identities AS (
  SELECT party_id,
    COALESCE('user:' || user_id::text, 'guest:' || guest_id::text, 'score:' || id::text) AS identity_key,
    min(id::text)::uuid AS participant_id, min(created_at) AS admitted_at,
    bool_and(deleted_at IS NOT NULL) AS removed
  FROM scores GROUP BY party_id, identity_key
)
INSERT INTO party_participants (id, party_id, user_id, display_name, avatar_seed,
  original_identity, status, departure_reason, active_player_claim, admitted_at)
SELECT i.participant_id, s.party_id, s.user_id, COALESCE(u.username, g.username),
  COALESCE(g.avatar_seed, u.id::text),
  jsonb_strip_nulls(jsonb_build_object('userId', s.user_id, 'guestId', s.guest_id)),
  CASE WHEN p.status = 'ended' THEN 'FINISHED'
    WHEN s.user_id IS NOT NULL AND NOT i.removed AND p.deleted_at IS NULL THEN 'ADMITTED' ELSE 'LEFT' END,
  CASE WHEN s.guest_id IS NOT NULL THEN 'LEGACY_IDENTITY_RETIRED' ELSE NULL END,
  p.status = 'waiting' AND p.deleted_at IS NULL AND s.user_id IS NOT NULL AND NOT i.removed,
  i.admitted_at
FROM identities i JOIN scores s ON s.id = i.participant_id
JOIN parties p ON p.id = s.party_id LEFT JOIN users u ON u.id = s.user_id LEFT JOIN guests g ON g.id = s.guest_id;
--> statement-breakpoint
WITH identities AS (
  SELECT party_id,
    COALESCE('user:' || user_id::text, 'guest:' || guest_id::text, 'score:' || id::text) AS identity_key,
    min(id::text)::uuid AS participant_id
  FROM scores GROUP BY party_id, identity_key
)
UPDATE scores s SET participant_id = i.participant_id FROM identities i
WHERE i.party_id = s.party_id AND i.identity_key =
  COALESCE('user:' || s.user_id::text, 'guest:' || s.guest_id::text, 'score:' || s.id::text);
--> statement-breakpoint
ALTER TABLE scores ALTER COLUMN participant_id SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "auth_accounts" ADD CONSTRAINT "auth_accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "identity_retirements" ADD CONSTRAINT "identity_retirements_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "identity_transfers" ADD CONSTRAINT "identity_transfers_source_user_id_users_id_fk" FOREIGN KEY ("source_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "identity_transfers" ADD CONSTRAINT "identity_transfers_target_user_id_users_id_fk" FOREIGN KEY ("target_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "identity_transfers" ADD CONSTRAINT "identity_transfers_participant_id_party_participants_id_fk" FOREIGN KEY ("participant_id") REFERENCES "public"."party_participants"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "party_command_receipts" ADD CONSTRAINT "party_command_receipts_party_id_parties_id_fk" FOREIGN KEY ("party_id") REFERENCES "public"."parties"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "party_ownership" ADD CONSTRAINT "party_ownership_party_id_parties_id_fk" FOREIGN KEY ("party_id") REFERENCES "public"."parties"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "party_participants" ADD CONSTRAINT "party_participants_party_id_parties_id_fk" FOREIGN KEY ("party_id") REFERENCES "public"."parties"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "party_participants" ADD CONSTRAINT "party_participants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "round_executions" ADD CONSTRAINT "round_executions_party_id_parties_id_fk" FOREIGN KEY ("party_id") REFERENCES "public"."parties"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "authAccounts_userId_idx" ON "auth_accounts" USING btree ("user_id");
--> statement-breakpoint
CREATE INDEX "authSessions_userId_idx" ON "auth_sessions" USING btree ("user_id");
--> statement-breakpoint
CREATE INDEX "authVerifications_identifier_idx" ON "auth_verifications" USING btree ("identifier");
--> statement-breakpoint
CREATE INDEX "identity_transfers_source_idx" ON "identity_transfers" USING btree ("source_user_id","state");
--> statement-breakpoint
CREATE INDEX "identity_transfers_expiry_idx" ON "identity_transfers" USING btree ("expires_at","state");
--> statement-breakpoint
CREATE INDEX "party_ownership_expiry_idx" ON "party_ownership" USING btree ("expires_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "party_participants_party_user_key" ON "party_participants" USING btree ("party_id","user_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "party_participants_active_player_key" ON "party_participants" USING btree ("user_id") WHERE "party_participants"."active_player_claim" = true;
--> statement-breakpoint
CREATE INDEX "party_participants_party_idx" ON "party_participants" USING btree ("party_id","id");
--> statement-breakpoint
CREATE INDEX "round_executions_party_idx" ON "round_executions" USING btree ("party_id","created_at","id");
--> statement-breakpoint
ALTER TABLE "parties" ADD CONSTRAINT "parties_current_round_execution_id_round_executions_id_fk" FOREIGN KEY ("current_round_execution_id") REFERENCES "public"."round_executions"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "scores" ADD CONSTRAINT "scores_participant_id_party_participants_id_fk" FOREIGN KEY ("participant_id") REFERENCES "public"."party_participants"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "scores" ADD CONSTRAINT "scores_round_execution_id_round_executions_id_fk" FOREIGN KEY ("round_execution_id") REFERENCES "public"."round_executions"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "scores_round_participant_key" ON "scores" USING btree ("round_execution_id","participant_id");
--> statement-breakpoint
CREATE INDEX "scores_participant_idx" ON "scores" USING btree ("participant_id");
--> statement-breakpoint
ALTER TABLE "scores" DROP COLUMN "user_id";
--> statement-breakpoint
ALTER TABLE "scores" DROP COLUMN "guest_id";
--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_email_unique" UNIQUE("email");
--> statement-breakpoint
ALTER TABLE "scores" ADD CONSTRAINT "scores_outcome_check" CHECK ("scores"."outcome" IN ('correct', 'incorrect', 'unanswered', 'void', 'unavailable'));
--> statement-breakpoint
DROP TABLE user_sessions;
--> statement-breakpoint
DROP TABLE user_authentications;
--> statement-breakpoint
DROP TABLE guests;
