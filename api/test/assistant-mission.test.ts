import { describe, expect, it } from 'vitest';
import type { AdminUser, ApiError, Client, Mission, MissionDossierCreated, MissionDossierInput, MissionDraft, MissionDraftSummary } from '../../shared/types';
import { ADMIN, CONSULTANT, call, json, login } from './helpers';

const BASE = '/api/admin/mission-workflow';

const MISSION: MissionDossierInput['mission'] = {
  label: 'Factory .NET',
  startDate: '2026-12-01',
  endDate: '2027-03-31',
  tjm: 650,
  purpose: 'Développement fullstack',
  location: 'Paris',
  paymentTermsDays: 30,
  purchaseOrder: null,
  clientValidation: true,
  validatorName: 'Claire Martin',
  validatorEmail: 'c.martin@client.fr',
};

const post = (cookie: string, body: unknown) => call(`${BASE}/dossiers`, { method: 'POST', cookie, body });
const clients = async (cookie: string) => json<Client[]>(await call('/api/admin/clients', { cookie }));
const users = async (cookie: string) => json<AdminUser[]>(await call('/api/admin/users', { cookie }));

describe('Assistant « Nouvelle mission » : création', () => {
  it('client et consultant existants', async () => {
    const admin = await login(ADMIN);
    const res = await post(admin, { client: { id: 'c-beta' }, consultant: { id: 'u-jd' }, mission: MISSION });
    expect(res.status).toBe(201);
    const created = await json<MissionDossierCreated>(res);
    expect(created).toMatchObject({ clientId: 'c-beta', consultantId: 'u-jd' });

    const missions = await json<Mission[]>(await call('/api/admin/missions', { cookie: admin }));
    const m = missions.find((x) => x.id === created.missionId)!;
    expect(m).toMatchObject({ label: 'Factory .NET', tjm: 650, clientValidation: true, validatorEmail: 'c.martin@client.fr', paymentTermsDays: 30 });
    expect(m.activities.map((a) => a.label)).toEqual(['Prestation']);
  });

  it('nouveau client et nouveau consultant créés avec la mission', async () => {
    const admin = await login(ADMIN);
    const res = await post(admin, {
      client: { create: { name: 'Delta Immobilier', siret: '90211455600018', city: 'Paris', representativeName: 'Claire Martin' } },
      consultant: { create: { name: 'Inès Moreau', email: 'ines.moreau@example.com', qualification: 'Développeuse .NET' } },
      mission: MISSION,
    });
    expect(res.status).toBe(201);
    const { clientId, consultantId } = await json<MissionDossierCreated>(res);
    expect((await clients(admin)).find((c) => c.id === clientId)).toMatchObject({ name: 'Delta Immobilier', siret: '90211455600018', representativeName: 'Claire Martin' });
    expect((await users(admin)).find((u) => u.id === consultantId)).toMatchObject({ name: 'Inès Moreau', role: 'consultant', qualification: 'Développeuse .NET', active: true });
  });

  it('tout ou rien : un refus ne laisse ni client ni consultant orphelin', async () => {
    const admin = await login(ADMIN);
    // Email du consultant déjà pris : 409, le nouveau client n'est pas créé.
    const taken = await post(admin, { client: { create: { name: 'Orphelin 1' } }, consultant: { create: { name: 'Doublon', email: CONSULTANT } }, mission: MISSION });
    expect(taken.status).toBe(409);
    expect((await json<ApiError>(taken)).error).toMatch(/choisissez-le dans la liste/);

    // Règle de mission (fin avant début) : 400, ni client ni consultant créés.
    const bad = await post(admin, {
      client: { create: { name: 'Orphelin 2' } },
      consultant: { create: { name: 'Orphelin', email: 'orphelin@example.com' } },
      mission: { ...MISSION, endDate: '2026-11-01' },
    });
    expect(bad.status).toBe(400);

    const names = (await clients(admin)).map((c) => c.name);
    expect(names).not.toContain('Orphelin 1');
    expect(names).not.toContain('Orphelin 2');
    expect((await users(admin)).map((u) => u.email)).not.toContain('orphelin@example.com');
  });

  it('client archivé ou inconnu refusé', async () => {
    const admin = await login(ADMIN);
    const { id } = await json<{ id: string }>(await call('/api/admin/clients', { method: 'POST', cookie: admin, body: { name: 'Archivé' } }));
    await call(`/api/admin/clients/${id}/archive`, { method: 'POST', cookie: admin });
    expect((await post(admin, { client: { id }, consultant: { id: 'u-jd' }, mission: MISSION })).status).toBe(400);
    expect((await post(admin, { client: { id: 'inconnu' }, consultant: { id: 'u-jd' }, mission: MISSION })).status).toBe(400);
  });

  it('réservé à l’administration', async () => {
    const consultant = await login(CONSULTANT);
    expect((await post(consultant, { client: { id: 'c-beta' }, consultant: { id: 'u-jd' }, mission: MISSION })).status).toBe(403);
    expect((await call(`${BASE}/drafts`, { cookie: consultant })).status).toBe(403);
  });
});

describe('Assistant « Nouvelle mission » : brouillons', () => {
  it('enregistrement, reprise, puis suppression à la création de la mission', async () => {
    const admin = await login(ADMIN);
    const data = { client: { mode: 'existant', id: 'c-beta' }, mission: { label: 'Brouillon' } };
    const put = await call(`${BASE}/drafts/d-1`, { method: 'PUT', cookie: admin, body: { title: 'Client Beta · Brouillon', step: 2, data } });
    expect(put.status).toBe(200);
    // Mise à jour du même brouillon.
    await call(`${BASE}/drafts/d-1`, { method: 'PUT', cookie: admin, body: { title: 'Client Beta · Brouillon', step: 3, data } });

    const list = await json<MissionDraftSummary[]>(await call(`${BASE}/drafts`, { cookie: admin }));
    expect(list).toEqual([expect.objectContaining({ id: 'd-1', step: 3, title: 'Client Beta · Brouillon' })]);
    expect((await json<MissionDraft>(await call(`${BASE}/drafts/d-1`, { cookie: admin }))).data).toEqual(data);

    const res = await post(admin, { client: { id: 'c-beta' }, consultant: { id: 'u-jd' }, mission: MISSION, draftId: 'd-1' });
    expect(res.status).toBe(201);
    expect(await json<MissionDraftSummary[]>(await call(`${BASE}/drafts`, { cookie: admin }))).toEqual([]);
  });

  it('un administrateur ne lit ni n’écrase le brouillon d’un autre', async () => {
    const admin = await login(ADMIN);
    await call('/api/admin/users', { method: 'POST', cookie: admin, body: { email: 'admin2@orkidea.fr', name: 'Admin 2', role: 'admin' } });
    const other = await login('admin2@orkidea.fr');
    await call(`${BASE}/drafts/d-2`, { method: 'PUT', cookie: admin, body: { title: 'À moi', step: 0, data: {} } });

    expect((await call(`${BASE}/drafts/d-2`, { cookie: other })).status).toBe(404);
    expect((await call(`${BASE}/drafts/d-2`, { method: 'PUT', cookie: other, body: { title: 'Volé', step: 1, data: {} } })).status).toBe(404);
    expect((await call(`${BASE}/drafts/d-2`, { method: 'DELETE', cookie: other })).status).toBe(404);
    expect((await json<MissionDraft>(await call(`${BASE}/drafts/d-2`, { cookie: admin }))).title).toBe('À moi');
  });

  it('brouillon trop volumineux refusé', async () => {
    const admin = await login(ADMIN);
    const res = await call(`${BASE}/drafts/d-3`, { method: 'PUT', cookie: admin, body: { title: 'Gros', step: 0, data: { x: 'a'.repeat(60_000) } } });
    expect(res.status).toBe(400);
  });
});
