CREATE TABLE IF NOT EXISTS google_connections (
  id text PRIMARY KEY CHECK (id = 'search-console'),
  sealed_token text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
