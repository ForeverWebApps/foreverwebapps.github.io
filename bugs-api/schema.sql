-- Known issues database (Cloudflare D1). Apply with:
--   npx wrangler d1 execute foreverwebapps-bugs --remote --file=schema.sql

CREATE TABLE IF NOT EXISTS issues (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  -- pending: waiting for approval, never shown publicly
  -- approved: on the public board
  -- rejected: hidden (spam, not a bug, ...)
  -- merged: a duplicate; its reporters were added to merged_into
  state       TEXT NOT NULL DEFAULT 'pending',
  title       TEXT NOT NULL,
  summary     TEXT NOT NULL DEFAULT '',
  game        TEXT NOT NULL DEFAULT 'both',   -- s1f | s2a | both
  status      TEXT NOT NULL DEFAULT 'open',   -- open | investigating | fix-testing | fixed | wontfix
  fixed_in    TEXT NOT NULL DEFAULT '',       -- port version, e.g. 1.0.28
  device      TEXT NOT NULL DEFAULT '',       -- device / iOS notes
  steps       TEXT NOT NULL DEFAULT '',       -- steps to reproduce
  reporters   TEXT NOT NULL DEFAULT '[]',     -- JSON [{ "name": "...", "source": "github|reddit|site", "url": "..." }]
  source_ref  TEXT UNIQUE,                    -- "github:Owner/repo#12" for synced GitHub issues
  source_url  TEXT NOT NULL DEFAULT '',
  merged_into INTEGER,
  admin_note  TEXT NOT NULL DEFAULT '',       -- private, never sent publicly
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  approved_at TEXT
);
CREATE INDEX IF NOT EXISTS issues_state ON issues (state);

-- "Is it fixed?" poll: one vote per device per issue. voter is a hash of a random ID kept on the device.
CREATE TABLE IF NOT EXISTS votes (
  issue_id   INTEGER NOT NULL,
  voter      TEXT NOT NULL,
  vote       INTEGER NOT NULL,                -- 1 = fixed for me, -1 = still broken
  updated_at TEXT NOT NULL,
  PRIMARY KEY (issue_id, voter)
);

-- Rate limits, keyed by a salted hash of the IP that changes every day (no IPs are stored)
CREATE TABLE IF NOT EXISTS limits (
  key      TEXT PRIMARY KEY,
  count    INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);
