import { describe, expect, it } from 'vitest';
import type { ProjectRequest } from '../../shared/arbitrage';
import type { ProjectDetail } from '../../shared/projets';
import { ADMIN, CONSULTANT, call, json, login } from './helpers';

const BASE = '/api/admin/project-requests';

describe('demandes de projets et arbitrage', () => {
  it('réservé aux admins', async () => {
    expect((await call(BASE, { cookie: await login(CONSULTANT) })).status).toBe(403);
  });

  it('création, tri par priorité, refus motivé, acceptation qui crée le projet', async () => {
    const admin = await login(ADMIN);
    const mk = async (body: object) => json<ProjectRequest>(await call(BASE, { method: 'POST', cookie: admin, body }));
    const low = await mk({ title: 'Refonte intranet', value: 2, urgency: 2, risk: 4 });
    const high = await mk({ title: 'Portail client', clientId: 'c-alpha', requester: 'Marie Martin', value: 5, urgency: 4, risk: 2, estimatedBudget: 45_000_00 });
    expect(high.score).toBeGreaterThan(low.score);
    expect(high.client).toBe('Client Alpha');
    expect((await call(BASE, { method: 'POST', cookie: admin, body: { title: 'X', value: 6 } })).status).toBe(400);

    let list = await json<ProjectRequest[]>(await call(BASE, { cookie: admin }));
    expect(list.map((r) => r.title)).toEqual(['Portail client', 'Refonte intranet']);

    // Refus : motif obligatoire, puis demande figée.
    expect((await call(`${BASE}/${low.id}/decision`, { method: 'POST', cookie: admin, body: { status: 'REFUSEE' } })).status).toBe(400);
    const refused = await json<ProjectRequest>(await call(`${BASE}/${low.id}/decision`, { method: 'POST', cookie: admin, body: { status: 'REFUSEE', note: 'Hors périmètre' } }));
    expect(refused).toMatchObject({ status: 'REFUSEE', decisionNote: 'Hors périmètre' });
    expect((await call(`${BASE}/${low.id}`, { method: 'PATCH', cookie: admin, body: { value: 5 } })).status).toBe(409);

    // À l'étude, puis acceptation : projet en cadrage avec budget estimé, valeur et risque.
    await call(`${BASE}/${high.id}/decision`, { method: 'POST', cookie: admin, body: { status: 'A_L_ETUDE' } });
    expect((await call(`${BASE}/${high.id}/accept`, { method: 'POST', cookie: admin, body: { startDate: '2027-02-01', endDate: '2027-01-01' } })).status).toBe(400);
    const accepted = await call(`${BASE}/${high.id}/accept`, { method: 'POST', cookie: admin, body: { startDate: '2027-02-01', endDate: '2027-07-31', note: 'Validé en comité' } });
    expect(accepted.status).toBe(201);
    const { projectId } = await json<{ projectId: string }>(accepted);
    const project = await json<ProjectDetail>(await call(`/api/admin/projects/${projectId}`, { cookie: admin }));
    expect(project).toMatchObject({ name: 'Portail client', client: 'Client Alpha', status: 'CADRAGE', value: 5, risk: 2, startDate: '2027-02-01', endDate: '2027-07-31' });
    expect(project.totals.budget).toBe(45_000_00);

    list = await json<ProjectRequest[]>(await call(BASE, { cookie: admin }));
    expect(list.find((r) => r.id === high.id)).toMatchObject({ status: 'ACCEPTEE', projectId, decisionNote: 'Validé en comité' });
    expect((await call(`${BASE}/${high.id}/accept`, { method: 'POST', cookie: admin, body: { startDate: '2027-02-01', endDate: '2027-07-31' } })).status).toBe(409);
    expect((await call(`${BASE}/${high.id}`, { method: 'DELETE', cookie: admin })).status).toBe(409);
    expect((await call(`${BASE}/${low.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200);
  });

  it('valeur et risque modifiables sur un projet', async () => {
    const admin = await login(ADMIN);
    const { id } = await json<{ id: string }>(await call('/api/admin/projects', { method: 'POST', cookie: admin, body: { name: 'P', startDate: '2026-12-01', endDate: '2027-01-31', value: 4 } }));
    const p = await json<ProjectDetail>(await call(`/api/admin/projects/${id}`, { method: 'PATCH', cookie: admin, body: { risk: 5 } }));
    expect(p).toMatchObject({ value: 4, risk: 5 });
    expect((await call(`/api/admin/projects/${id}`, { method: 'PATCH', cookie: admin, body: { risk: 9 } })).status).toBe(400);
  });
});
