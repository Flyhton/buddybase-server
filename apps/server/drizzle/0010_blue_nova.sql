ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "family_name_confirmed" boolean DEFAULT false NOT NULL;
