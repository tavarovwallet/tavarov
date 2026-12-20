CREATE TABLE IF NOT EXISTS link_events (
  kind TEXT NOT NULL CHECK (kind IN ('view','start','created','copied','opened','wallet','success_screen')),
  token TEXT NOT NULL,
  occurred INTEGER NOT NULL,
  PRIMARY KEY(kind,token)
);
CREATE INDEX IF NOT EXISTS link_events_time ON link_events(occurred,kind);
