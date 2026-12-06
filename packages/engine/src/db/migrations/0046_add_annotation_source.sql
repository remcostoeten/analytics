ALTER TABLE annotations ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'manual';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'annotations_source_check' AND conrelid = 'annotations'::regclass
  ) THEN
    ALTER TABLE annotations ADD CONSTRAINT annotations_source_check CHECK (source IN ('manual', 'auto'));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS annotations_auto_release_idx ON annotations (project_id, title)
  WHERE source = 'auto' AND kind = 'release';
