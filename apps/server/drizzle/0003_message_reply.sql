ALTER TABLE "messages" ADD COLUMN IF NOT EXISTS "reply_to_id" text;--> statement-breakpoint
ALTER TABLE "messages" DROP CONSTRAINT IF EXISTS "messages_reply_to_id_messages_id_fk";--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_reply_to_id_messages_id_fk" FOREIGN KEY ("reply_to_id") REFERENCES "public"."messages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_messages_reply_to" ON "messages" USING btree ("reply_to_id");
