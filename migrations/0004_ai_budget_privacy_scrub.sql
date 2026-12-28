-- Audit wave 2 (2026-12-28): global daily AI budget counter, and scrub
-- legacy exact coordinates / last-seen timestamps from locations.
-- exact_lat/exact_lon/last_seen_at stay as deprecated columns (schema
-- compatibility) but only grid values are written from now on.
CREATE TABLE IF NOT EXISTS ai_usage (
  day TEXT PRIMARY KEY,
  calls INTEGER NOT NULL DEFAULT 0
);
UPDATE locations
SET exact_lat = grid_lat,
    exact_lon = grid_lon,
    last_seen_at = first_seen_at,
    display_name = substr(display_name, 1, 80);
