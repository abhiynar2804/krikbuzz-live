import type pg from "pg";

// Idempotent, so it is safe to run on every start
export const schema = `
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE CHECK (email = lower(email)),
  password_hash TEXT NOT NULL,
  name          TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS balls (
  seq            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  match_id       TEXT NOT NULL,
  innings        INTEGER NOT NULL CHECK (innings >= 1),
  over_number    INTEGER NOT NULL CHECK (over_number BETWEEN 1 AND 20),
  ball_in_over   INTEGER NOT NULL CHECK (ball_in_over BETWEEN 1 AND 6),
  striker        TEXT NOT NULL,
  non_striker    TEXT NOT NULL,
  bowler         TEXT NOT NULL,
  runs_bat       INTEGER NOT NULL DEFAULT 0 CHECK (runs_bat >= 0),
  extra_runs     INTEGER NOT NULL DEFAULT 0 CHECK (extra_runs >= 0),
  extra_type     TEXT CHECK (extra_type IN ('wide', 'noball', 'bye', 'legbye')),
  is_legal       BOOLEAN NOT NULL,
  is_wicket      BOOLEAN NOT NULL DEFAULT false,
  dismissal      TEXT,
  dismissed      TEXT,
  commentary     TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS balls_match_seq ON balls (match_id, seq);
CREATE INDEX IF NOT EXISTS balls_match_innings ON balls (match_id, innings);
-- Stops two server instances (e.g. during a redeploy) from bowling the same legal ball
CREATE UNIQUE INDEX IF NOT EXISTS balls_one_legal
  ON balls (match_id, innings, over_number, ball_in_over) WHERE is_legal;

CREATE TABLE IF NOT EXISTS predictions (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id    TEXT NOT NULL,
  innings     INTEGER NOT NULL CHECK (innings >= 1),
  over_number INTEGER NOT NULL CHECK (over_number BETWEEN 1 AND 20),
  bucket      TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  points      INTEGER,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, match_id, innings, over_number)
);
CREATE INDEX IF NOT EXISTS predictions_over ON predictions (match_id, innings, over_number);

CREATE TABLE IF NOT EXISTS chat_messages (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id   TEXT NOT NULL,
  text       TEXT NOT NULL CHECK (char_length(text) BETWEEN 1 AND 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_match_id ON chat_messages (match_id, id);
`;

export async function migrate(pool: pg.Pool): Promise<void> {
  await pool.query(schema);
}
