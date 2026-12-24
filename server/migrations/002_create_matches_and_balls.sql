CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  teams JSONB NOT NULL,
  players JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('live', 'paused')),
  cycle INTEGER NOT NULL DEFAULT 1 CHECK (cycle >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS balls (
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seq BIGINT NOT NULL,
  cycle INTEGER NOT NULL CHECK (cycle >= 1),
  innings SMALLINT NOT NULL CHECK (innings IN (1, 2)),
  over INTEGER NOT NULL CHECK (over >= 1 AND over <= 20),
  ball INTEGER NOT NULL CHECK (ball >= 0 AND ball <= 6),
  batter TEXT NOT NULL,
  bowler TEXT NOT NULL,
  runs_bat INTEGER NOT NULL CHECK (runs_bat >= 0),
  extras INTEGER NOT NULL DEFAULT 0 CHECK (extras >= 0),
  extra_type TEXT CHECK (extra_type IS NULL OR extra_type IN ('wide', 'no_ball', 'bye', 'leg_bye')),
  wicket BOOLEAN NOT NULL DEFAULT FALSE,
  legal BOOLEAN NOT NULL,
  PRIMARY KEY (match_id, seq)
);

CREATE INDEX IF NOT EXISTS balls_match_cycle_idx ON balls (match_id, cycle, seq);
