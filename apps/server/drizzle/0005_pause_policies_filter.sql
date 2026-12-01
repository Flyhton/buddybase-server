-- Migration 0005: Pause, Sicherheits-Policies und Chat-Filter
ALTER TABLE screen_time_rules ADD COLUMN IF NOT EXISTS paused_until bigint;
--> statement-breakpoint
ALTER TABLE screen_time_rules ADD COLUMN IF NOT EXISTS ptt_required boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE screen_time_rules ADD COLUMN IF NOT EXISTS block_strangers boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE screen_time_rules ADD COLUMN IF NOT EXISTS dm_voice_only boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE screen_time_rules ADD COLUMN IF NOT EXISTS chat_filter text NOT NULL DEFAULT 'aus';
