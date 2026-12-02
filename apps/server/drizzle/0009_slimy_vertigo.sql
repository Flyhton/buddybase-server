ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "family_name" text;--> statement-breakpoint
UPDATE "accounts" SET "family_name" = 'Familie ' || COALESCE(NULLIF(split_part(trim("display_name"), ' ', -1), ''), "display_name") WHERE "account_type" = 'adult' AND "family_name" IS NULL;
