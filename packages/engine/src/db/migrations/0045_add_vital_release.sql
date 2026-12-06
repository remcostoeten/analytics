ALTER TABLE web_vitals ADD COLUMN IF NOT EXISTS release text;

CREATE INDEX IF NOT EXISTS web_vitals_project_release_ts_idx ON web_vitals (project_id, release, ts);
