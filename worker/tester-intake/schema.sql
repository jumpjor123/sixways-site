-- Sixways tester intake — signup queue (D1).
-- One row per tester identity. email_key is the UNIQUE identity:
-- NFC + lowercase of the submitted address — the exact normalization
-- the mailer uses for its dedupe key, so a tester is one identity
-- across form, console list, ledger and mailer. The intake INSERT
-- uses ON CONFLICT(email_key) DO NOTHING: a repeat submission
-- updates nothing and returns the same success (see DESIGN.md).
CREATE TABLE IF NOT EXISTS signups (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  email             TEXT NOT NULL,        -- as submitted (display/contact)
  email_key         TEXT NOT NULL UNIQUE, -- NFC + lowercase identity key
  name              TEXT,
  platform          TEXT NOT NULL CHECK (platform IN ('android','iphone','both')),
  country           TEXT,
  lang              TEXT CHECK (lang IS NULL OR lang IN ('en','fr')), -- page language at first signup; NULL = unknown (pre-capture rows, old/malformed clients)
  src               TEXT CHECK (src IS NULL OR src IN ('reddit','youtube','instagram','x','search','direct','share','other')), -- coarse bucket derived on-device (2026-12-19); NULL = unknown/pre-capture
  source            TEXT NOT NULL DEFAULT 'form',  -- form | referral | test
  is_test           INTEGER NOT NULL DEFAULT 0,
  status            TEXT NOT NULL DEFAULT 'received'
                    CHECK (status IN ('received','console_added','invited','opted_in','closed')),
  claimed_by        TEXT,                 -- finisher identity while claimed
  claimed_at        TEXT,                 -- ISO 8601 UTC; 30-minute lease
  console_added_at  TEXT,                 -- ISO 8601 UTC per transition
  invited_at        TEXT,
  mailer_message_id TEXT,                 -- from the mailer's 200/409 record
  opted_in_at       TEXT,
  notes             TEXT,
  created_at        TEXT NOT NULL,        -- ISO 8601 UTC
  updated_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_signups_status ON signups (status, created_at);
