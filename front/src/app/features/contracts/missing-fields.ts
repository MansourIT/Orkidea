/**
 * Variables vides d'un contrat → champs à compléter, et fiche où ils s'enregistrent.
 * Les informations d'Orkidea (societe.*) se complètent dans les Paramètres, pas ici.
 */

export type FixTarget = 'client' | 'mission' | 'consultant';
export type FixKind = 'text' | 'email' | 'number' | 'date' | 'textarea';

export interface FixField {
  target: FixTarget;
  /** Nom du champ dans l'API (PATCH de la fiche). */
  field: string;
  label: string;
  kind: FixKind;
  /** Variables du contrat que ce champ alimente. */
  vars: string[];
}

export const FIX_FIELDS: readonly FixField[] = [
  { target: 'client', field: 'name', label: 'Raison sociale du client', kind: 'text', vars: ['client.raison_sociale'] },
  { target: 'client', field: 'siret', label: 'SIRET du client', kind: 'text', vars: ['client.siret'] },
  { target: 'client', field: 'address', label: 'Adresse du client', kind: 'text', vars: ['client.adresse'] },
  { target: 'client', field: 'postalCode', label: 'Code postal', kind: 'text', vars: ['client.adresse'] },
  { target: 'client', field: 'city', label: 'Ville', kind: 'text', vars: ['client.adresse'] },
  { target: 'client', field: 'representativeName', label: 'Signataire du client', kind: 'text', vars: ['client.representant.nom'] },
  { target: 'client', field: 'representativeRole', label: 'Fonction du signataire', kind: 'text', vars: ['client.representant.fonction'] },
  { target: 'client', field: 'contractEmail', label: 'Email pour les contrats', kind: 'email', vars: ['client.email_contrats'] },
  { target: 'consultant', field: 'qualification', label: 'Qualification du consultant', kind: 'text', vars: ['consultant.qualification'] },
  { target: 'mission', field: 'purpose', label: 'Objet de la prestation', kind: 'textarea', vars: ['mission.objet'] },
  { target: 'mission', field: 'location', label: 'Lieu d’exécution', kind: 'text', vars: ['mission.lieu'] },
  { target: 'mission', field: 'terms', label: 'Modalités d’exécution', kind: 'textarea', vars: ['mission.modalites'] },
  { target: 'mission', field: 'tjm', label: 'TJM (€ HT)', kind: 'number', vars: ['mission.tjm', 'mission.tjm_lettres'] },
  { target: 'mission', field: 'paymentTermsDays', label: 'Délai de paiement (jours)', kind: 'number', vars: ['mission.delai_paiement'] },
  { target: 'mission', field: 'endDate', label: 'Date de fin', kind: 'date', vars: ['mission.date_fin'] },
  { target: 'mission', field: 'validatorName', label: 'Valideur des CRA', kind: 'text', vars: ['mission.validateur.nom'] },
  { target: 'mission', field: 'validatorEmail', label: 'Email du valideur', kind: 'email', vars: ['mission.validateur.email'] },
];

/** Champs à proposer pour les variables manquantes (dans l'ordre du formulaire). */
export function fieldsToFix(missing: readonly string[]): FixField[] {
  const m = new Set(missing);
  return FIX_FIELDS.filter((f) => f.vars.some((v) => m.has(v)));
}

/** Variables d'Orkidea manquantes : à compléter dans les Paramètres. */
export function missingCompanyVars(missing: readonly string[]): string[] {
  return missing.filter((k) => k.startsWith('societe.'));
}

/** Variables manquantes qu'aucun champ ne permet de compléter ici (ex. mission sans date de fin citée). */
export function unfixableVars(missing: readonly string[]): string[] {
  const covered = new Set(FIX_FIELDS.flatMap((f) => f.vars));
  return missing.filter((k) => !k.startsWith('societe.') && !covered.has(k));
}

/**
 * Valeurs saisies → corps des PATCH, par fiche. Les champs laissés vides ne sont pas envoyés ;
 * les nombres acceptent la virgule (« 650,5 »). Erreur si un nombre est invalide.
 */
export function fixPayloads(fields: readonly FixField[], values: Record<string, string>): { payloads: Partial<Record<FixTarget, Record<string, string | number>>>; error: string | null } {
  const payloads: Partial<Record<FixTarget, Record<string, string | number>>> = {};
  for (const f of fields) {
    const raw = (values[key(f)] ?? '').trim();
    if (!raw) continue;
    let v: string | number = raw;
    if (f.kind === 'number') {
      const n = Number(raw.replace(/\s/g, '').replace(',', '.'));
      if (!Number.isFinite(n) || n < 0) return { payloads: {}, error: `${f.label} : nombre invalide.` };
      v = n;
    }
    (payloads[f.target] ??= {})[f.field] = v;
  }
  return { payloads, error: null };
}

/** Identifiant de saisie d'un champ (unique entre fiches). */
export const key = (f: FixField) => `${f.target}.${f.field}`;
