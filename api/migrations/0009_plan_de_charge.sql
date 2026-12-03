-- Plan de charge : jours prévus par consultant, par projet et par mois (le réel vient des CRA).
CREATE TABLE capacity_plans (
  project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id     TEXT NOT NULL REFERENCES users(id),
  month       TEXT NOT NULL,
  days        REAL NOT NULL CHECK (days > 0 AND days <= 31),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (project_id, user_id, month)
);
CREATE INDEX idx_capacity_plans_user ON capacity_plans(user_id, month);
