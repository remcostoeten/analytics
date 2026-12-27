CREATE TABLE IF NOT EXISTS actions (
  id text PRIMARY KEY,
  project_id text NOT NULL,
  name text NOT NULL,
  matchers jsonb NOT NULL,
  trigger jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS actions_project_name_idx ON actions (project_id, name);

CREATE OR REPLACE FUNCTION action_glob(value text, pattern text) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT value LIKE replace(replace(replace(replace(pattern, '\', '\\'), '%', '\%'), '_', '\_'), '*', '%')
$$;

CREATE OR REPLACE FUNCTION action_matches(matchers jsonb, event_name text, meta jsonb, path text) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT COALESCE(bool_or(
    CASE
      WHEN m.value ? 'event' THEN
        event_name = m.value->>'event'
        AND COALESCE(meta, '{}'::jsonb) @> COALESCE(m.value->'props', '{}'::jsonb)
      WHEN m.value ? 'autocapture' THEN
        event_name = 'autocapture'
        AND (
          m.value->'autocapture'->>'selector' IS NULL
          OR right(meta->>'selector', length(m.value->'autocapture'->>'selector')) = m.value->'autocapture'->>'selector'
        )
        AND (m.value->'autocapture'->>'text' IS NULL OR action_glob(meta->>'text', m.value->'autocapture'->>'text'))
        AND (m.value->'autocapture'->>'href' IS NULL OR action_glob(meta->>'href', m.value->'autocapture'->>'href'))
      WHEN m.value ? 'pageview' THEN
        event_name = 'pageview' AND action_glob(path, m.value->'pageview'->>'path')
      ELSE false
    END
  ), false)
  FROM jsonb_array_elements(matchers) AS m
$$;
