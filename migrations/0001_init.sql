-- NextWeather history + AI summary cache.
-- Location identity is the 2dp coordinate grid cell ONLY (grid_key
-- unique); names are display metadata and never key history rows, so
-- same-name places (Springfield CO vs IL) cannot collide and renames
-- cannot split a location.
CREATE TABLE IF NOT EXISTS locations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  grid_key TEXT NOT NULL UNIQUE,
  grid_lat REAL NOT NULL,
  grid_lon REAL NOT NULL,
  cell_min_lat REAL NOT NULL,
  cell_max_lat REAL NOT NULL,
  cell_min_lon REAL NOT NULL,
  cell_max_lon REAL NOT NULL,
  exact_lat REAL NOT NULL,
  exact_lon REAL NOT NULL,
  display_name TEXT,
  aliases TEXT NOT NULL DEFAULT '[]',
  timezone TEXT,
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS daily_history (
  location_id INTEGER NOT NULL REFERENCES locations(id),
  date TEXT NOT NULL,
  tmax_f REAL,
  tmin_f REAL,
  tmean_f REAL,
  precip_in REAL,
  snowfall_in REAL,
  wind_max_mph REAL,
  weather_code INTEGER,
  source TEXT NOT NULL,
  timezone TEXT,
  provisional INTEGER NOT NULL DEFAULT 0,
  fetched_at INTEGER NOT NULL,
  PRIMARY KEY (location_id, date)
);
CREATE INDEX IF NOT EXISTS idx_daily_history_location_date
  ON daily_history (location_id, date);
CREATE TABLE IF NOT EXISTS ai_summaries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  location_id INTEGER NOT NULL REFERENCES locations(id),
  cache_key TEXT NOT NULL,
  summary TEXT NOT NULL,
  model TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (location_id, cache_key)
);
