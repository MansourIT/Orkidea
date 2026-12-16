-- Orkidea CRA — archivage des clients (suppression logique).
-- Un client archivé n'est jamais supprimé : ses missions, CRA, contrats et factures restent intacts.
-- Il disparaît seulement de la liste des clients et des choix proposés pour une nouvelle mission.
ALTER TABLE clients ADD COLUMN archived_at TEXT;
