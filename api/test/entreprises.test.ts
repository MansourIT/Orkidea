import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CompanyLookup } from '../../shared/entreprises';
import { SAMPLE_RESULT } from '../../shared/entreprises.fixture';
import { ADMIN, CONSULTANT, call, login } from './helpers';

const realFetch = globalThis.fetch;
function mockApi(response: () => Response) {
  const seen: URL[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.hostname !== 'recherche-entreprises.api.gouv.fr') return realFetch(input, init);
    seen.push(url);
    return response();
  });
  return seen;
}

describe('recherche d’entreprises (données publiques)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('est réservée aux admins', async () => {
    expect((await call('/api/admin/companies?q=edf')).status).toBe(401);
    const consultant = await login(CONSULTANT);
    expect((await call('/api/admin/companies?q=edf', { cookie: consultant })).status).toBe(403);
  });

  it('transmet seulement le texte recherché et renvoie des fiches prêtes à l’emploi', async () => {
    const admin = await login(ADMIN);
    const seen = mockApi(() => Response.json({ results: [SAMPLE_RESULT], total_results: 1, page: 1, per_page: 8, total_pages: 1 }));
    const res = await call(`/api/admin/companies?q=${encodeURIComponent('552 081 317')}`, { cookie: admin });
    expect(res.status).toBe(200);
    const body = await res.json<CompanyLookup[]>();
    expect(body).toHaveLength(1);
    expect(body[0]).toMatchObject({ siren: '552081317', siret: '55208131766522', vatNumber: 'FR03552081317', city: 'PARIS' });
    expect(seen).toHaveLength(1);
    expect(seen[0].searchParams.get('q')).toBe('552081317');
    expect(seen[0].searchParams.get('per_page')).toBe('8');
  });

  it('refuse une recherche trop courte', async () => {
    const admin = await login(ADMIN);
    expect((await call('/api/admin/companies?q=ab', { cookie: admin })).status).toBe(400);
  });

  it('traduit les erreurs du service public', async () => {
    const admin = await login(ADMIN);
    mockApi(() => new Response('{}', { status: 429 }));
    const limited = await call('/api/admin/companies?q=edf', { cookie: admin });
    expect(limited.status).toBe(503);
    expect((await limited.json<{ error: string }>()).error).toMatch(/Trop de recherches/);

    vi.restoreAllMocks();
    mockApi(() => new Response('oops', { status: 500 }));
    expect((await call('/api/admin/companies?q=edf', { cookie: admin })).status).toBe(502);
  });
});
