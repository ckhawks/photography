-- The print board at /admin/prints: which photos I would print, in ranked tiers.
--
-- One JSON document rather than columns on Photo or a row per photo. This is
-- planning for my walls, not something the site shows, so no public query
-- should have to know about it; and a ranking is a statement about the whole
-- list, so it is read and written whole.
--
-- version goes up by one per save. A save names the version it started from and
-- is refused if that is no longer current, so a tab left open on one computer
-- cannot overwrite what was done on another.

CREATE TABLE IF NOT EXISTS "PrintBoard" (
  "id"        INTEGER PRIMARY KEY CHECK ("id" = 1),
  "version"   INTEGER NOT NULL,
  "data"      JSONB NOT NULL,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
