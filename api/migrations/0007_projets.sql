-- Gestion de projets : portefeuille, budget (prévu / engagé / réel / atterrissage), jalons.
-- Montants en centimes d'euro (INTEGER). Le réel des prestations internes n'est pas stocké :
-- il est calculé depuis les CRA validés des missions rattachées (jours × TJM).

CREATE TABLE projects (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  client_id    TEXT REFERENCES clients(id),
  lead_id      TEXT REFERENCES users(id),
  kind         TEXT NOT NULL DEFAULT 'BUILD' CHECK (kind IN ('BUILD', 'RUN')),
  status       TEXT NOT NULL DEFAULT 'CADRAGE' CHECK (status IN ('CADRAGE', 'EN_COURS', 'SUSPENDU', 'CLOS')),
  weather      TEXT NOT NULL DEFAULT 'SOLEIL' CHECK (weather IN ('SOLEIL', 'NUAGES', 'ORAGE')),
  progress     INTEGER NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  start_date   TEXT NOT NULL,
  end_date     TEXT NOT NULL,
  description  TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  created_by   TEXT REFERENCES users(id),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (end_date >= start_date)
);
CREATE INDEX idx_projects_status ON projects(status);

-- Une mission appartient à un seul projet : ses CRA validés alimentent le réel de ce projet.
CREATE TABLE project_missions (
  project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  mission_id  TEXT NOT NULL UNIQUE REFERENCES missions(id),
  PRIMARY KEY (project_id, mission_id)
);

CREATE TABLE budget_lines (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  category    TEXT NOT NULL CHECK (category IN ('INTERNE', 'SOUS_TRAITANCE', 'LICENCES', 'MATERIEL', 'FRAIS', 'AUTRE')),
  label       TEXT NOT NULL,
  budget      INTEGER NOT NULL DEFAULT 0 CHECK (budget >= 0),
  committed   INTEGER NOT NULL DEFAULT 0 CHECK (committed >= 0),
  -- Reste à faire estimé par le chef de projet ; NULL = budget restant (budget − réel, au moins 0).
  remaining   INTEGER CHECK (remaining IS NULL OR remaining >= 0),
  position    INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_budget_lines_project ON budget_lines(project_id);

-- Dépenses réelles hors prestations internes : factures fournisseurs, licences, notes de frais.
CREATE TABLE project_costs (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  line_id     TEXT NOT NULL REFERENCES budget_lines(id),
  date        TEXT NOT NULL,
  label       TEXT NOT NULL,
  reference   TEXT,
  amount      INTEGER NOT NULL CHECK (amount > 0),
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  created_by  TEXT REFERENCES users(id)
);
CREATE INDEX idx_project_costs_project ON project_costs(project_id);

CREATE TABLE project_milestones (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  label       TEXT NOT NULL,
  date        TEXT NOT NULL,
  done        INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_project_milestones_project ON project_milestones(project_id);
