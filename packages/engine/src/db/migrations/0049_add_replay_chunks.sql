CREATE TABLE IF NOT EXISTS replay_chunks (
  project_id text NOT NULL,
  session_id text NOT NULL,
  seq integer NOT NULL,
  visitor_id text NOT NULL,
  bytes integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, session_id, seq)
);

CREATE INDEX IF NOT EXISTS replay_chunks_project_created_idx ON replay_chunks (project_id, created_at);
