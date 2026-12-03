-- Feuille de route : dépendances entre projets (le projet ne devrait pas démarrer avant la fin de son prédécesseur).
CREATE TABLE project_dependencies (
  project_id     TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  depends_on_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  PRIMARY KEY (project_id, depends_on_id),
  CHECK (project_id <> depends_on_id)
);
CREATE INDEX idx_project_dependencies_on ON project_dependencies(depends_on_id);
