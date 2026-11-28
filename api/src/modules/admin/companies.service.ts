import { COMPANY_SEARCH_URL, normalizeCompanyQuery, toCompanyLookups, type CompanyLookup } from '../../../../shared/entreprises';
import { fail } from '../../core/errors';

/**
 * Recherche dans l'API publique Recherche d'entreprises (sans clé, Licence Ouverte).
 * Appelée depuis le Worker : le navigateur de l'admin ne contacte que app.orkidea.fr,
 * et seul le texte recherché (nom ou numéro d'entreprise) est transmis.
 */
export async function searchCompanies(q: string): Promise<CompanyLookup[]> {
  const query = normalizeCompanyQuery(q);
  const url = new URL(COMPANY_SEARCH_URL);
  url.searchParams.set('q', query);
  url.searchParams.set('per_page', '8');
  url.searchParams.set('page', '1');
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { accept: 'application/json', 'user-agent': 'orkidea-cra' },
      signal: AbortSignal.timeout(8000),
      // Les fiches changent peu : cache d'une heure au bord du réseau Cloudflare.
      cf: { cacheTtl: 3600, cacheEverything: true },
    } as RequestInit);
  } catch {
    throw fail(502, 'Service de recherche d’entreprises injoignable, réessayez dans un instant');
  }
  if (res.status === 429) throw fail(503, 'Trop de recherches d’entreprises en peu de temps, réessayez dans quelques secondes');
  if (res.status === 400) return [];
  if (!res.ok) throw fail(502, `Service de recherche d’entreprises indisponible (${res.status})`);
  return toCompanyLookups(await res.json(), query);
}
