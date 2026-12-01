-- Migration 0004: Feature-Fenster (Chat/Voice), Klassenstufe und Bonuszeit
ALTER TABLE screen_time_rules ADD COLUMN IF NOT EXISTS chat_windows jsonb;
--> statement-breakpoint
ALTER TABLE screen_time_rules ADD COLUMN IF NOT EXISTS voice_windows jsonb;
--> statement-breakpoint
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS grade bigint NOT NULL DEFAULT 4;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS time_bonuses (
  id text PRIMARY KEY,
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  day text NOT NULL,
  minutes bigint NOT NULL,
  source text NOT NULL,
  subject text,
  note text,
  created_at bigint NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_time_bonuses_account_day ON time_bonuses (account_id, day);
