-- Relances automatiques : journal des envois. La clé (série, rang) empêche tout doublon,
-- même si la tâche planifiée est rejouée ou lancée à la main le même jour.
CREATE TABLE reminders (
  series    TEXT NOT NULL,          -- ex. retard:u-jd:2026-11, valid:<cra>, facture:<id>
  rank      INTEGER NOT NULL,       -- 1 = première relance
  kind      TEXT NOT NULL CHECK (kind IN ('FIN_DE_MOIS', 'CRA_EN_RETARD', 'CRA_REJETE', 'VALIDATION', 'FACTURE_IMPAYEE')),
  target    TEXT NOT NULL,          -- email du destinataire
  label     TEXT NOT NULL,          -- description lisible (consultant, mois, facture…)
  ref_id    TEXT,                   -- CRA ou facture concerné
  day       TEXT NOT NULL,          -- jour de l'envoi à Paris (YYYY-MM-DD) : base des cadences
  sent_at   TEXT NOT NULL,
  PRIMARY KEY (series, rank)
);
CREATE INDEX idx_reminders_sent ON reminders(sent_at);
