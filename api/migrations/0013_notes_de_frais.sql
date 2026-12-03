-- Notes de frais rattachées au CRA du mois. Montants en centimes. Justificatif dans R2 (bucket des contrats, préfixe frais/).
-- Une dépense « refacturable » rattachée à une mission est ajoutée à la facture du mois (montant HT).
CREATE TABLE expenses (
  id             TEXT PRIMARY KEY,
  timesheet_id   TEXT NOT NULL REFERENCES timesheets(id) ON DELETE CASCADE,
  date           TEXT NOT NULL,
  category       TEXT NOT NULL CHECK (category IN ('TRANSPORT', 'KILOMETRES', 'REPAS', 'HEBERGEMENT', 'AUTRE')),
  description    TEXT NOT NULL,
  amount_ttc     INTEGER NOT NULL CHECK (amount_ttc > 0),
  vat            INTEGER NOT NULL DEFAULT 0 CHECK (vat >= 0),
  mission_id     TEXT REFERENCES missions(id),
  rebillable     INTEGER NOT NULL DEFAULT 0,
  receipt_key    TEXT,
  receipt_name   TEXT,
  receipt_type   TEXT,
  receipt_size   INTEGER,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  CHECK (vat <= amount_ttc),
  CHECK (rebillable = 0 OR mission_id IS NOT NULL)
);
CREATE INDEX idx_expenses_timesheet ON expenses(timesheet_id);
CREATE INDEX idx_expenses_mission ON expenses(mission_id);
