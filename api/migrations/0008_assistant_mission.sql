-- Orkidea CRA — assistant « Nouvelle mission » : brouillons enregistrés à chaque étape.
-- Un brouillon appartient à l'administrateur qui l'a commencé ; il est supprimé à la création de la mission.
-- data_json est l'état de l'écran (client, consultant, mission) : l'API le stocke sans l'interpréter.
CREATE TABLE mission_drafts (
  id          TEXT PRIMARY KEY,
  created_by  TEXT NOT NULL REFERENCES users(id),
  title       TEXT NOT NULL,
  step        INTEGER NOT NULL DEFAULT 0,
  data_json   TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX idx_mission_drafts_author ON mission_drafts(created_by, updated_at);
