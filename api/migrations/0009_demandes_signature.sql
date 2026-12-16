-- Orkidea CRA — demandes de signature du contrat commercial (client, puis Orkidea ; le salarié porté ne signe pas).
-- Une demande = un envoi au signataire du client, avec un lien personnel vers le PDF émis (jeton stocké haché).
-- Un nouvel envoi (relance) remplace la demande en attente ; le dépôt du PDF signé la clôt.
-- provider : mode de signature. « manuel » = le client signe le PDF et le renvoie, Orkidea dépose la version signée.
-- D'autres modes (signature électronique en ligne, fournisseur externe) s'ajouteront sans changer cette table.
CREATE TABLE signature_requests (
  id            TEXT PRIMARY KEY,
  contract_id   TEXT NOT NULL REFERENCES contracts(id),
  provider      TEXT NOT NULL CHECK (provider IN ('manuel')),
  signer_name   TEXT,
  signer_email  TEXT NOT NULL,
  message       TEXT,
  token_hash    TEXT NOT NULL UNIQUE,
  status        TEXT NOT NULL CHECK (status IN ('EN_ATTENTE', 'SIGNE', 'REMPLACE', 'ANNULE')),
  expires_at    TEXT NOT NULL,
  opened_at     TEXT,
  completed_at  TEXT,
  created_at    TEXT NOT NULL,
  created_by    TEXT REFERENCES users(id)
);
CREATE INDEX idx_signature_requests_contract ON signature_requests(contract_id, created_at);
