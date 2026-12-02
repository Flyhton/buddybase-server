ALTER TABLE "rooms" ADD COLUMN IF NOT EXISTS "family_id" text;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rooms_family_id_accounts_id_fk') THEN
    ALTER TABLE "rooms" ADD CONSTRAINT "rooms_family_id_accounts_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint
UPDATE "rooms" SET "family_id" = COALESCE((SELECT "parent_account_id" FROM "accounts" WHERE "id" = "rooms"."created_by"), "created_by") WHERE "type" <> 'dm' AND "family_id" IS NULL;
