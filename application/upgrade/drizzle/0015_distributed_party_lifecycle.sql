CREATE TABLE "party_transfers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"installation_id" uuid NOT NULL,
	"party_id" uuid NOT NULL,
	"drain_id" uuid,
	"kind" text NOT NULL,
	"state" text NOT NULL,
	"source_worker_instance_id" uuid,
	"source_room_id" text,
	"destination_worker_instance_id" uuid,
	"destination_room_id" text,
	"destination_worker_generation" bigint,
	"source_generation" bigint NOT NULL,
	"destination_generation" bigint,
	"previously_running" boolean DEFAULT false NOT NULL,
	"controllers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"activated_at" timestamp with time zone,
	"resume_after" timestamp with time zone,
	"source_settled" boolean DEFAULT false NOT NULL,
	"coordination_started_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"terminal_at" timestamp with time zone,
	CONSTRAINT "party_transfers_kind_check" CHECK ("party_transfers"."kind" IN ('HANDOVER', 'RECOVERY')),
	CONSTRAINT "party_transfers_state_check" CHECK ("party_transfers"."state" IN ('REQUESTED', 'PREPARED', 'FINISHING', 'TRANSFERRED', 'ACTIVE', 'COMPLETED', 'CANCELED')),
	CONSTRAINT "party_transfers_different_workers_check" CHECK ("party_transfers"."source_worker_instance_id" IS NULL OR "party_transfers"."destination_worker_instance_id" IS NULL OR "party_transfers"."source_worker_instance_id" <> "party_transfers"."destination_worker_instance_id")
);
--> statement-breakpoint
CREATE TABLE "worker_drains" (
	"id" uuid PRIMARY KEY NOT NULL,
	"installation_id" uuid NOT NULL,
	"worker_instance_id" uuid NOT NULL,
	"generation" bigint NOT NULL,
	"state" text NOT NULL,
	"cancellation_requested" boolean DEFAULT false NOT NULL,
	"deferral" text,
	"coordination_started_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"terminal_at" timestamp with time zone,
	CONSTRAINT "worker_drains_state_check" CHECK ("worker_drains"."state" IN ('REQUESTED', 'DRAINING', 'DEFERRED', 'CANCELED', 'COMPLETED'))
);
--> statement-breakpoint
CREATE TABLE "worker_instances" (
	"id" uuid PRIMARY KEY NOT NULL,
	"installation_id" uuid NOT NULL,
	"platform_reference" text NOT NULL,
	"process_id" text NOT NULL,
	"release_id" text NOT NULL,
	"public_address" text NOT NULL,
	"generation" bigint DEFAULT 1 NOT NULL,
	"admission" text NOT NULL,
	"drain_id" uuid,
	"route_ready" boolean DEFAULT false NOT NULL,
	"registered_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "worker_instances_generation_check" CHECK ("worker_instances"."generation" > 0 AND "worker_instances"."generation" <= 9007199254740991),
	CONSTRAINT "worker_instances_admission_check" CHECK ("worker_instances"."admission" IN ('STARTING', 'SERVING', 'DRAINING', 'RETIRED'))
);
--> statement-breakpoint
ALTER TABLE "party_ownership" ADD COLUMN "transfer_id" uuid;--> statement-breakpoint
ALTER TABLE "party_transfers" ADD CONSTRAINT "party_transfers_party_id_parties_id_fk" FOREIGN KEY ("party_id") REFERENCES "public"."parties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "party_transfers" ADD CONSTRAINT "party_transfers_drain_id_worker_drains_id_fk" FOREIGN KEY ("drain_id") REFERENCES "public"."worker_drains"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "party_transfers" ADD CONSTRAINT "party_transfers_source_worker_instance_id_worker_instances_id_fk" FOREIGN KEY ("source_worker_instance_id") REFERENCES "public"."worker_instances"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "party_transfers" ADD CONSTRAINT "party_transfers_destination_worker_instance_id_worker_instances_id_fk" FOREIGN KEY ("destination_worker_instance_id") REFERENCES "public"."worker_instances"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "worker_drains" ADD CONSTRAINT "worker_drains_worker_instance_id_worker_instances_id_fk" FOREIGN KEY ("worker_instance_id") REFERENCES "public"."worker_instances"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "worker_instances" ADD CONSTRAINT "worker_instances_drain_id_worker_drains_id_fk" FOREIGN KEY ("drain_id") REFERENCES "public"."worker_drains"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "party_transfers_active_party_key" ON "party_transfers" USING btree ("party_id") WHERE "party_transfers"."terminal_at" IS NULL;--> statement-breakpoint
CREATE INDEX "party_transfers_drain_idx" ON "party_transfers" USING btree ("drain_id");--> statement-breakpoint
CREATE INDEX "party_transfers_party_generation_idx" ON "party_transfers" USING btree ("party_id","destination_generation");--> statement-breakpoint
CREATE INDEX "party_transfers_reconciliation_idx" ON "party_transfers" USING btree ("installation_id","terminal_at","created_at");--> statement-breakpoint
CREATE INDEX "worker_drains_installation_idx" ON "worker_drains" USING btree ("installation_id","terminal_at");--> statement-breakpoint
CREATE UNIQUE INDEX "worker_drains_active_worker_key" ON "worker_drains" USING btree ("worker_instance_id") WHERE "worker_drains"."terminal_at" IS NULL;--> statement-breakpoint
CREATE INDEX "worker_instances_installation_idx" ON "worker_instances" USING btree ("installation_id","id");--> statement-breakpoint
CREATE INDEX "worker_instances_reconciliation_idx" ON "worker_instances" USING btree ("installation_id","id") WHERE "worker_instances"."admission" <> 'RETIRED' OR "worker_instances"."route_ready";--> statement-breakpoint
ALTER TABLE "party_ownership" ADD CONSTRAINT "party_ownership_transfer_id_party_transfers_id_fk" FOREIGN KEY ("transfer_id") REFERENCES "public"."party_transfers"("id") ON DELETE restrict ON UPDATE no action;