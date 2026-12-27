CREATE TABLE IF NOT EXISTS source_maps (
  project_id text NOT NULL,
  release text NOT NULL,
  file text NOT NULL,
  bytes integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, release, file)
);
