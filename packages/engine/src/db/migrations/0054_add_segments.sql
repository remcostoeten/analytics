CREATE TABLE IF NOT EXISTS segments (
  id text PRIMARY KEY,
  project_id text NOT NULL,
  name text NOT NULL,
  filters jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS segments_project_name_idx ON segments (project_id, name);
