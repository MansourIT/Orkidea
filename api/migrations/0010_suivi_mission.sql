-- Orkidea CRA — suivi de mission : accès du consultant.
-- invited_at : dernière invitation envoyée ; last_login_at : dernière connexion (la première vaut « accès ouvert »).
ALTER TABLE users ADD COLUMN invited_at TEXT;
ALTER TABLE users ADD COLUMN last_login_at TEXT;
-- Invitation du consultant programmée : envoyée automatiquement au dépôt du contrat signé.
ALTER TABLE missions ADD COLUMN invite_on_signature INTEGER NOT NULL DEFAULT 0;
