import { describe, expect, it } from 'vitest';
import type { ProjectRequest, RequestEvent } from '../../shared/arbitrage';
import type { CommitteeReport } from '../../shared/comite';
import { addDays } from '../../shared/feuille-de-route';
import { today } from '../src/core/clock';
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

  it('historique des arbitrages : chaque décision tracée, même après suppression', async () => {
    const admin = await login(ADMIN);
    const r = await json<ProjectRequest>(await call(BASE, { method: 'POST', cookie: admin, body: { title: 'Chatbot RH' } }));
    await call(`${BASE}/${r.id}`, { method: 'PATCH', cookie: admin, body: { value: 4 } });
    await call(`${BASE}/${r.id}/decision`, { method: 'POST', cookie: admin, body: { status: 'A_L_ETUDE' } });
    await call(`${BASE}/${r.id}/decision`, { method: 'POST', cookie: admin, body: { status: 'REFUSEE', note: 'Pas prioritaire' } });
    await call(`${BASE}/${r.id}/decision`, { method: 'POST', cookie: admin, body: { status: 'NOUVELLE' } });
    await call(`${BASE}/${r.id}`, { method: 'DELETE', cookie: admin });
    const events = await json<RequestEvent[]>(await call(`${BASE}/history`, { cookie: admin }));
    expect(events.map((e) => [e.action, e.requestTitle, e.note])).toEqual([
      ['SUPPRESSION', 'Chatbot RH', null],
      ['REOUVERTURE', 'Chatbot RH', null],
      ['REFUS', 'Chatbot RH', 'Pas prioritaire'],
      ['ETUDE', 'Chatbot RH', null],
      ['MODIFICATION', 'Chatbot RH', null],
      ['CREATION', 'Chatbot RH', null],
    ]);
    expect(events[0].actor).toBe('Admin Orkidea');
  });

  it('synthèse pour le comité : projets à risque d’abord, jalons, demandes, décisions, PDF', async () => {
    const admin = await login(ADMIN);
    const d = today();
    const mk = async (name: string, weather: string) =>
      (await json<{ id: string }>(await call('/api/admin/projects', { method: 'POST', cookie: admin, body: { name, startDate: addDays(d, -60), endDate: addDays(d, 120), status: 'EN_COURS', weather } }))).id;
    const calm = await mk('Calme', 'SOLEIL');
    const storm = await mk('Tempête', 'ORAGE');
    await mk('Fini', 'SOLEIL').then((id) => call(`/api/admin/projects/${id}`, { method: 'PATCH', cookie: admin, body: { status: 'CLOS' } }));
    await call(`/api/admin/projects/${calm}/lines`, { method: 'POST', cookie: admin, body: { category: 'LICENCES', label: 'Cloud', budget: 1_000_00, committed: 0, remaining: null } });
    await call(`/api/admin/projects/${storm}/milestones`, { method: 'POST', cookie: admin, body: { label: 'Recette', date: addDays(d, -3) } });
    await call(`/api/admin/projects/${calm}/milestones`, { method: 'POST', cookie: admin, body: { label: 'Lot 2', date: addDays(d, 10) } });
    await call(`/api/admin/projects/${calm}/milestones`, { method: 'POST', cookie: admin, body: { label: 'Trop loin', date: addDays(d, 90) } });
    await call(BASE, { method: 'POST', cookie: admin, body: { title: 'Nouvelle appli', value: 5, urgency: 5, risk: 1 } });

    const report = await json<CommitteeReport>(await call('/api/admin/committee', { cookie: admin }));
    expect(report.date).toBe(d);
    expect(report.totals).toMatchObject({ projects: 2, budget: 1_000_00 });
    expect(report.weather).toEqual({ SOLEIL: 1, NUAGES: 0, ORAGE: 1 });
    expect(report.projects.map((p) => p.name)).toEqual(['Tempête', 'Calme']);
    expect(report.milestones.map((m) => [m.label, m.late])).toEqual([['Recette', true], ['Lot 2', false]]);
    expect(report.requests.map((r) => r.title)).toEqual(['Nouvelle appli']);
    expect(report.decisions.map((e) => e.action)).toEqual(['CREATION']);

    const pdf = await call('/api/admin/committee/pdf', { cookie: admin });
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    expect(pdf.headers.get('content-disposition')).toContain(`synthese-portefeuille-${d}.pdf`);
    const bytes = new Uint8Array(await pdf.arrayBuffer());
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
    expect((await call('/api/admin/committee', { cookie: await login(CONSULTANT) })).status).toBe(403);
  });
});
