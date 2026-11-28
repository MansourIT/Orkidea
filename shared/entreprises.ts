/**
 * Recherche d'entreprises françaises dans les données publiques de l'État
 * (API Recherche d'entreprises de la DINUM : répertoire Sirene de l'INSEE et RNE,
 * Licence Ouverte Etalab 2.0, sans clé). Les entreprises non diffusibles n'y figurent pas.
 */

export const COMPANY_SEARCH_URL = 'https://recherche-entreprises.api.gouv.fr/search';
export const COMPANY_SOURCE = 'API Recherche d’entreprises (INSEE Sirene, RNE), données publiques sous Licence Ouverte';

/** Fiche normalisée, prête à compléter un client. */
export interface CompanyLookup {
  siren: string;
  /** SIRET de l'établissement retenu : celui recherché s'il est donné, sinon le siège. */
  siret: string | null;
  name: string;
  address: string | null;
  postalCode: string | null;
  city: string | null;
  /** N° de TVA intracommunautaire calculé depuis le SIREN (clé officielle). À vérifier sur VIES pour une société non assujettie. */
  vatNumber: string;
  nafCode: string | null;
  /** false si l'entreprise ou l'établissement est fermé (état administratif « C »). */
  active: boolean;
  isHeadOffice: boolean;
  creationDate: string | null;
  /** Premier dirigeant personne physique, s'il est publié. */
  representative: { name: string; role: string | null } | null;
}

/** Contrôle de Luhn, commun au SIREN (9 chiffres) et au SIRET (14 chiffres). La Poste (356000000) fait exception pour ses SIRET. */
export function luhnValid(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let n = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}

export const isSiren = (s: string) => /^\d{9}$/.test(s) && luhnValid(s);
export const isSiret = (s: string) => /^\d{14}$/.test(s) && (luhnValid(s) || s.startsWith('356000000'));

/** N° de TVA intracommunautaire français : FR + clé (12 + 3 × (SIREN mod 97)) mod 97 sur 2 chiffres + SIREN. */
export function vatNumberFromSiren(siren: string): string {
  const key = (12 + 3 * (Number(siren) % 97)) % 97;
  return `FR${String(key).padStart(2, '0')}${siren}`;
}

/** Texte saisi normalisé pour la recherche : un SIREN ou SIRET saisi avec des espaces est recollé. */
export function normalizeCompanyQuery(q: string): string {
  const t = q.trim().replace(/\s+/g, ' ');
  const digits = t.replace(/[\s.]/g, '');
  return /^\d{9}$|^\d{14}$/.test(digits) ? digits : t;
}

type Raw = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null);
const obj = (v: unknown): Raw | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : null);
const arr = (v: unknown): Raw[] => (Array.isArray(v) ? v.map(obj).filter((x): x is Raw => !!x) : []);

const capitalize = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
/** « JEAN-PIERRE » → « Jean-Pierre », « DE LA FONTAINE » → « de la Fontaine ». */
export function personName(s: string): string {
  const small = new Set(['de', 'du', 'des', 'la', 'le', 'd', 'l', 'van', 'von', 'der']);
  return s
    .toLowerCase()
    .split(/(\s+|-|')/)
    .map((part, i) => (/^(\s+|-|')$/.test(part) ? part : i > 0 && small.has(part) ? part : capitalize(part)))
    .join('');
}

/** Ligne d'adresse (numéro, voie, complément) d'un établissement Sirene. */
function streetLine(e: Raw): string | null {
  const parts = [str(e['numero_voie']), str(e['indice_repetition']), str(e['type_voie']), str(e['libelle_voie'])].filter(Boolean);
  const street = parts.join(' ').trim();
  const complement = str(e['complement_adresse']);
  const line = [complement, street].filter(Boolean).join(', ');
  if (line) return line;
  // Repli : adresse complète, sans le code postal et la commune.
  const full = str(e['adresse']);
  const cp = str(e['code_postal']);
  if (!full) return null;
  const cut = cp ? full.split(cp)[0] : full;
  return cut.replace(/[\s,]+$/, '') || null;
}

/** Convertit un résultat brut de l'API en fiche client, en retenant l'établissement recherché s'il est donné. */
export function toCompanyLookup(raw: unknown, wantedSiret?: string): CompanyLookup | null {
  const r = obj(raw);
  const siren = r && str(r['siren']);
  if (!r || !siren || !/^\d{9}$/.test(siren)) return null;
  const siege = obj(r['siege']);
  const matching = arr(r['matching_etablissements']);
  const etab = (wantedSiret && [siege, ...matching].find((e) => e && str(e['siret']) === wantedSiret)) || siege || matching[0] || null;
  const name = str(r['nom_raison_sociale']) ?? str(r['nom_complet']);
  if (!name) return null;

  const person = arr(r['dirigeants']).find((d) => str(d['type_dirigeant']) !== 'personne morale' && str(d['nom']));
  const representative = person
    ? {
        name: personName([str(person['prenoms'])?.split(' ')[0], str(person['nom'])].filter(Boolean).join(' ')),
        role: str(person['qualite']),
      }
    : null;

  const companyActive = str(r['etat_administratif']) !== 'C';
  const etabActive = !etab || str(etab['etat_administratif']) !== 'F';
  return {
    siren,
    siret: (etab && str(etab['siret'])) || null,
    name,
    address: etab ? streetLine(etab) : null,
    postalCode: etab ? str(etab['code_postal']) : null,
    city: etab ? (str(etab['libelle_commune']) ?? str(etab['libelle_commune_etranger'])) : null,
    vatNumber: vatNumberFromSiren(siren),
    nafCode: str(r['activite_principale']) ?? (etab && str(etab['activite_principale'])),
    active: companyActive && etabActive,
    isHeadOffice: !!etab && (etab === siege || etab['est_siege'] === true),
    creationDate: str(r['date_creation']),
    representative,
  };
}

/** Liste de résultats d'une réponse `/search`. */
export function toCompanyLookups(body: unknown, query: string): CompanyLookup[] {
  const wanted = /^\d{14}$/.test(query) ? query : undefined;
  return arr(obj(body)?.['results'])
    .map((r) => toCompanyLookup(r, wanted))
    .filter((c): c is CompanyLookup => !!c);
}
