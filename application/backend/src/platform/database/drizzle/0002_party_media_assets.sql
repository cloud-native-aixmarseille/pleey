CREATE TABLE "party_media_assets" (
	"party_id" uuid NOT NULL,
	"media_asset_id" uuid NOT NULL,
	CONSTRAINT "party_media_assets_party_id_media_asset_id_pk" PRIMARY KEY("party_id","media_asset_id")
);
--> statement-breakpoint
ALTER TABLE "party_media_assets" ADD CONSTRAINT "party_media_assets_party_id_parties_id_fk" FOREIGN KEY ("party_id") REFERENCES "public"."parties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "party_media_assets" ADD CONSTRAINT "party_media_assets_media_asset_id_media_assets_id_fk" FOREIGN KEY ("media_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "party_media_assets_asset_idx" ON "party_media_assets" USING btree ("media_asset_id");