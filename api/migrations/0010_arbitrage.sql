-- Pilotage et arbitrage : valeur et risque des projets (1 à 5), demandes de projets à arbitrer.
ALTER TABLE projects ADD COLUMN value INTEGER CHECK (value IS NULL OR value BETWEEN 1 AND 5);
ALTER TABLE projects ADD COLUMN risk INTEGER CHECK (risk IS NULL OR risk BETWEEN 1 AND 5);

CREATE TABLE project_requests (
  id                TEXT PRIMARY KEY,
  title             TEXT NOT NULL,
  client_id         TEXT REFERENCES clients(id),
  requester         TEXT,
  description       TEXT,
  kind              TEXT NOT NULL DEFAULT 'BUILD' CHECK (kind IN ('BUILD', 'RUN')),
  estimated_budget  INTEGER NOT NULL DEFAULT 0 CHECK (estimated_budget >= 0),  -- centimes
  wished_start      TEXT,
  value             INTEGER NOT NULL DEFAULT 3 CHECK (value BETWEEN 1 AND 5),
  urgency           INTEGER NOT NULL DEFAULT 3 CHECK (urgency BETWEEN 1 AND 5),
  risk              INTEGER NOT NULL DEFAULT 3 CHECK (risk BETWEEN 1 AND 5),
  status            TEXT NOT NULL DEFAULT 'NOUVELLE' CHECK (status IN ('NOUVELLE', 'A_L_ETUDE', 'ACCEPTEE', 'REFUSEE')),
  decision_note     TEXT,
  project_id        TEXT REFERENCES projects(id) ON DELETE SET NULL,
  created_at        TEXT NOT NULL DEFAULT (datetime('now')),
  created_by        TEXT REFERENCES users(id),
  decided_at        TEXT,
  decided_by        TEXT REFERENCES users(id)
);
CREATE INDEX idx_project_requests_status ON project_requests(status);
