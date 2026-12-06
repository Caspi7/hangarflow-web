ALTER TABLE task_cards
  ADD COLUMN IF NOT EXISTS discipline TEXT NOT NULL DEFAULT 'Langs',
  ADD COLUMN IF NOT EXISTS ata_zone TEXT NOT NULL DEFAULT '100',
  ADD COLUMN IF NOT EXISTS task_type TEXT NOT NULL DEFAULT 'Routine',
  ADD COLUMN IF NOT EXISTS estimated_hours DOUBLE PRECISION NOT NULL DEFAULT 4,
  ADD COLUMN IF NOT EXISTS headcount INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS required_skill TEXT NOT NULL DEFAULT 'B1',
  ADD COLUMN IF NOT EXISTS power_state TEXT NOT NULL DEFAULT 'Any',
  ADD COLUMN IF NOT EXISTS material_status TEXT NOT NULL DEFAULT 'Beschikbaar';

CREATE TABLE IF NOT EXISTS lead_training_samples (
  id SERIAL PRIMARY KEY,
  review_id TEXT NOT NULL,
  check_id TEXT NOT NULL,
  card_id TEXT NOT NULL,
  task_code TEXT NOT NULL DEFAULT '',
  phase TEXT NOT NULL DEFAULT 'Inspectie',
  discipline TEXT NOT NULL DEFAULT 'Langs',
  work_area TEXT NOT NULL DEFAULT 'Romp Onder',
  ata_zone TEXT NOT NULL DEFAULT '100',
  task_type TEXT NOT NULL DEFAULT 'Routine',
  estimated_hours DOUBLE PRECISION NOT NULL DEFAULT 4,
  headcount INTEGER NOT NULL DEFAULT 1,
  required_skill TEXT NOT NULL DEFAULT 'B1',
  power_state TEXT NOT NULL DEFAULT 'Any',
  material_status TEXT NOT NULL DEFAULT 'Beschikbaar',
  is_critical_path BOOLEAN NOT NULL DEFAULT FALSE,
  duration_shifts INTEGER NOT NULL DEFAULT 1,
  predecessor_count INTEGER NOT NULL DEFAULT 0,
  successor_count INTEGER NOT NULL DEFAULT 0,
  old_shift INTEGER NOT NULL,
  new_shift INTEGER NOT NULL,
  moved_flag BOOLEAN NOT NULL DEFAULT FALSE,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'finalized'
);

CREATE INDEX IF NOT EXISTS idx_lead_training_samples_check ON lead_training_samples (check_id);
CREATE INDEX IF NOT EXISTS idx_lead_training_samples_moved ON lead_training_samples (moved_flag);
