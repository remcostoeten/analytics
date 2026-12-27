CREATE TABLE IF NOT EXISTS share_links (
  id text PRIMARY KEY,
  project_id text NOT NULL,
  name text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  last_used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS share_links_project_idx ON share_links (project_id);
