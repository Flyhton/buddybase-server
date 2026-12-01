-- Migration 0006: E-Mail-Verifikation für Eltern + Eltern-Kopplungscodes
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT false;
--> statement-breakpoint
UPDATE accounts SET email_verified = true WHERE account_type = 'adult';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS email_verifications (
  id text PRIMARY KEY,
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  expires_at bigint NOT NULL,
  attempts bigint NOT NULL DEFAULT 0,
  created_at bigint NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_email_verifications_account ON email_verifications (account_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS pairing_codes (
  id text PRIMARY KEY,
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  expires_at bigint NOT NULL,
  attempts bigint NOT NULL DEFAULT 0,
  used_at bigint,
  created_at bigint NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_pairing_codes_account ON pairing_codes (account_id);
