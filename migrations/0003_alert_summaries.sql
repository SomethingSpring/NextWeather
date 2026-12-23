-- Per-alert Granite summaries, cached by alert id + content hash + model
-- so repeat views cost 0 neurons and edited alerts re-summarize.
CREATE TABLE IF NOT EXISTS alert_summaries (
  alert_id TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  model TEXT NOT NULL,
  summary TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (alert_id, content_hash, model)
);
