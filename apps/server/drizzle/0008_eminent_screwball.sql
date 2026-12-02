CREATE TABLE IF NOT EXISTS "family_todos" (
	"id" text PRIMARY KEY NOT NULL,
	"family_id" text NOT NULL,
	"todo_key" text NOT NULL,
	"done_at" bigint NOT NULL,
	"done_by" text
);--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'family_todos_family_id_accounts_id_fk') THEN
    ALTER TABLE "family_todos" ADD CONSTRAINT "family_todos_family_id_accounts_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'family_todos_done_by_accounts_id_fk') THEN
    ALTER TABLE "family_todos" ADD CONSTRAINT "family_todos_done_by_accounts_id_fk" FOREIGN KEY ("done_by") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "family_todos_family_todo_unique" ON "family_todos" USING btree ("family_id","todo_key");
