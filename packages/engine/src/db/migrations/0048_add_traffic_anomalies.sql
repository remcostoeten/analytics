CREATE TABLE IF NOT EXISTS traffic_anomalies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id text NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  day date NOT NULL,
  metric text NOT NULL CHECK (metric IN ('visitors', 'pageviews')),
  direction text NOT NULL CHECK (direction IN ('up', 'down')),
  observed double precision NOT NULL,
  expected double precision NOT NULL,
  low double precision NOT NULL,
  high double precision NOT NULL,
  score double precision NOT NULL,
  explanation jsonb NOT NULL,
  bot_share_before double precision NOT NULL,
  bot_share_after double precision NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'dismissed')),
  dismissed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS traffic_anomalies_project_day_metric_idx
  ON traffic_anomalies (project_id, day, metric);

CREATE INDEX IF NOT EXISTS traffic_anomalies_project_day_idx ON traffic_anomalies (project_id, day);
