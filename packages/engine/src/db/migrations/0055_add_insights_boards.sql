CREATE TABLE IF NOT EXISTS insights (
  id text PRIMARY KEY,
  project_id text NOT NULL,
  name text NOT NULL,
  kind text NOT NULL,
  query jsonb NOT NULL,
  chart text,
  saved_query_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS insights_project_idx ON insights (project_id, name);

CREATE TABLE IF NOT EXISTS boards (
  id text PRIMARY KEY,
  project_id text NOT NULL,
  name text NOT NULL,
  items jsonb NOT NULL,
  public boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS boards_project_idx ON boards (project_id, name);

CREATE UNIQUE INDEX IF NOT EXISTS boards_one_public_idx ON boards (project_id) WHERE public;
