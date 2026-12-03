-- Historique des arbitrages : chaque création, modification et décision sur une demande de projet.
-- L'intitulé est recopié pour garder la trace même si la demande est supprimée ensuite.
CREATE TABLE project_request_events (
  id             TEXT PRIMARY KEY,
  request_id     TEXT NOT NULL,
  request_title  TEXT NOT NULL,
  action         TEXT NOT NULL CHECK (action IN ('CREATION', 'MODIFICATION', 'ETUDE', 'REFUS', 'REOUVERTURE', 'ACCEPTATION', 'SUPPRESSION')),
  note           TEXT,
  project_id     TEXT,
  actor_id       TEXT REFERENCES users(id),
  created_at     TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_project_request_events_date ON project_request_events(created_at);
CREATE INDEX idx_project_request_events_request ON project_request_events(request_id);
