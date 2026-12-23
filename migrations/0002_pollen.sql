-- US pollen cache (The Weather Company), one upstream call per
-- location grid cell per day. Keyed by location_id like history.
CREATE TABLE IF NOT EXISTS pollen_cache (
  location_id INTEGER NOT NULL REFERENCES locations(id),
  date TEXT NOT NULL,
  payload TEXT NOT NULL,
  fetched_at INTEGER NOT NULL,
  PRIMARY KEY (location_id, date)
);
