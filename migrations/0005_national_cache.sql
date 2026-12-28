-- National radar payload cache (stale-while-revalidate in Worker).
CREATE TABLE IF NOT EXISTS national_cache (
  region TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  generated_at INTEGER NOT NULL
);
