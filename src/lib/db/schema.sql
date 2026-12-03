CREATE TABLE IF NOT EXISTS clearsplit_workspaces (
  owner_email TEXT PRIMARY KEY,
  state_json JSONB NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS clearsplit_journal_entries (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  sequence INTEGER NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('expense', 'settlement', 'reversal')),
  description TEXT NOT NULL,
  reference_id TEXT NOT NULL,
  reverses_entry_id TEXT REFERENCES clearsplit_journal_entries(id),
  prev_hash CHAR(64) NOT NULL,
  entry_hash CHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (owner_email, sequence)
);

CREATE TABLE IF NOT EXISTS clearsplit_ledger_lines (
  id BIGSERIAL PRIMARY KEY,
  entry_id TEXT NOT NULL REFERENCES clearsplit_journal_entries(id) ON DELETE RESTRICT,
  account_id TEXT NOT NULL,
  member_id TEXT,
  amount_cents BIGINT NOT NULL CHECK (amount_cents <> 0)
);

CREATE TABLE IF NOT EXISTS clearsplit_payment_intents (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  from_member_id TEXT NOT NULL,
  to_member_id TEXT NOT NULL,
  amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
  receiver_pix_key TEXT NOT NULL,
  destination_fingerprint CHAR(64) NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'settled', 'refunded', 'expired')),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS clearsplit_webhook_events (
  event_id TEXT PRIMARY KEY,
  intent_id TEXT NOT NULL REFERENCES clearsplit_payment_intents(id),
  type TEXT NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS clearsplit_idempotency_keys (
  key TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  request_hash CHAR(64) NOT NULL,
  status_code INTEGER NOT NULL,
  response_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
