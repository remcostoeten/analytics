CREATE TABLE IF NOT EXISTS audit_log (
  id text PRIMARY KEY,
  actor_kind text NOT NULL CHECK (actor_kind IN ('user', 'token')),
  actor_id text NOT NULL,
  action text NOT NULL,
  target text NOT NULL,
  before jsonb,
  after jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS audit_log_newest_idx ON audit_log (created_at DESC, id DESC);
