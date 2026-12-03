import { describe, expect, it } from 'vitest';
import type { RoadmapProject } from '../../shared/feuille-de-route';
import type { CapacityView } from '../../shared/plan-de-charge';
import type { ProjectDetail, ProjectSummary } from '../../shared/projets';
import type { ApiError, Timesheet } from '../../shared/types';
import { ADMIN, CONSULTANT, MONTH, call, json, login } from './helpers';

const BASE = '/api/admin/projects';

/** CRA de novembre validé : 3 jours sur la mission Beta (sans validation client). */
async function validatedBeta(): Promise<void> {
  const cookie = await login(CONSULTANT);
  const save = await call(`/api/timesheets/${MONTH}`, {
    method: 'PUT',
    cookie,
    body: { entries: ['2026-11-02', '2026-11-03', '2026-11-04'].map((date) => ({ date, activityId: 'a-beta-dev', quantity: 1 })) },
  });
  expect(save.status).toBe(200);
  const sub = await json<Timesheet>(await call(`/api/timesheets/${MONTH}/submit`, { method: 'POST', cookie }));
  expect(sub.status).toBe('VALIDE');
}

describe('gestion de projets', () => {
  it('réservée aux admins', async () => {
    expect((await call(BASE)).status).toBe(401);
    expect((await call(BASE, { cookie: await login(CONSULTANT) })).status).toBe(403);
  });

  it('création, budget, réel automatique depuis les CRA validés, dépenses, alertes', async () => {
    const admin = await login(ADMIN);
    const bad = await call(BASE, { method: 'POST', cookie: admin, body: { name: 'X', startDate: '2026-12-01', endDate: '2026-11-01' } });
    expect(bad.status).toBe(400);

    const created = await call(BASE, { method: 'POST', cookie: admin, body: { name: 'Refonte Beta', clientId: 'c-beta', startDate: '2026-10-01', endDate: '2027-03-31', status: 'EN_COURS', progress: 10 } });
    expect(created.status).toBe(201);
    const { id } = await json<{ id: string }>(created);

    let p = await json<ProjectDetail>(await call(`${BASE}/${id}/lines`, { method: 'POST', cookie: admin, body: { category: 'INTERNE', label: 'Prestations internes', budget: 2_000_00, committed: 2_000_00, remaining: null } }));
    p = await json<ProjectDetail>(await call(`${BASE}/${id}/lines`, { method: 'POST', cookie: admin, body: { category: 'LICENCES', label: 'Cloud', budget: 500_00, committed: 0, remaining: null } }));
    expect(p.totals.budget).toBe(2_500_00);
    expect(p.totals.real).toBe(0);

    // CRA validé sur la mission Beta, rattachée ensuite au projet : le réel suit sans saisie.
    await validatedBeta();
    await call('/api/admin/missions/m-beta', { method: 'PATCH', cookie: admin, body: { tjm: 450 } });
    p = await json<ProjectDetail>(await call(`${BASE}/${id}/missions`, { method: 'PUT', cookie: admin, body: { missionIds: ['m-beta'] } }));
    const internal = p.lines.find((l) => l.category === 'INTERNE')!;
    expect(internal.real).toBe(1_350_00); // 3 j × 450 €
    expect(internal.sources).toEqual([{ label: 'Jean Dupont · Projet Beta', basis: '3 j × 450 €', amount: 1_350_00 }]);
    expect(p.missions.map((m) => m.id)).toEqual(['m-beta']);

    const licence = p.lines.find((l) => l.category === 'LICENCES')!;
    p = await json<ProjectDetail>(await call(`${BASE}/${id}/costs`, { method: 'POST', cookie: admin, body: { lineId: licence.id, date: '2026-11-10', label: 'Abonnement', reference: 'F-1', amount: 300_00 } }));
    expect(p.totals.real).toBe(1_650_00);
    expect(p.consumedPct).toBe(66);
    expect(p.alerts.map((a) => a.kind)).toEqual(['DERIVE']); // 66 % consommé pour 10 % d'avancement
    expect(p.curve.find((c) => c.month === '2026-11')?.real).toBe(1_650_00);

    // Reste à faire saisi : atterrissage au-delà du budget.
    p = await json<ProjectDetail>(await call(`${BASE}/${id}/lines/${internal.id}`, { method: 'PATCH', cookie: admin, body: { remaining: 1_500_00 } }));
    expect(p.totals.landing).toBe(1_350_00 + 1_500_00 + 500_00);
    expect(p.alerts.map((a) => a.kind)).toEqual(['DERIVE', 'DEPASSEMENT']);

    // Ligne avec dépense : suppression refusée ; dépense supprimée puis ligne.
    expect((await call(`${BASE}/${id}/lines/${licence.id}`, { method: 'DELETE', cookie: admin })).status).toBe(409);
    await call(`${BASE}/${id}/costs/${p.costs[0].id}`, { method: 'DELETE', cookie: admin });
    expect((await call(`${BASE}/${id}/lines/${licence.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200);

    // Avancement mis à jour : plus de dérive.
    p = await json<ProjectDetail>(await call(`${BASE}/${id}`, { method: 'PATCH', cookie: admin, body: { progress: 60, weather: 'NUAGES' } }));
    expect(p.alerts.map((a) => a.kind)).toEqual(['DEPASSEMENT']);
    expect(p.weather).toBe('NUAGES');

    const list = await json<ProjectSummary[]>(await call(BASE, { cookie: admin }));
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: 'Refonte Beta', client: 'Client Beta', totals: { real: 1_350_00 } });
  });

  it('une mission ne peut appartenir qu’à un projet ; suppression d’un projet', async () => {
    const admin = await login(ADMIN);
    const mk = async (name: string) => (await json<{ id: string }>(await call(BASE, { method: 'POST', cookie: admin, body: { name, startDate: '2026-11-01', endDate: '2026-12-31' } }))).id;
    const a = await mk('A');
    const b = await mk('B');
    await call(`${BASE}/${a}/missions`, { method: 'PUT', cookie: admin, body: { missionIds: ['m-alpha'] } });
    const taken = await call(`${BASE}/${b}/missions`, { method: 'PUT', cookie: admin, body: { missionIds: ['m-alpha'] } });
    expect(taken.status).toBe(409);
    expect((await json<ApiError>(taken)).details?.[0]).toContain('→ A');
    expect((await call(`${BASE}/${b}/missions`, { method: 'PUT', cookie: admin, body: { missionIds: ['inconnue'] } })).status).toBe(400);

    expect((await call(`${BASE}/${a}`, { method: 'DELETE', cookie: admin })).status).toBe(200);
    expect((await call(`${BASE}/${a}`, { cookie: admin })).status).toBe(404);
    // Mission libérée.
    expect((await call(`${BASE}/${b}/missions`, { method: 'PUT', cookie: admin, body: { missionIds: ['m-alpha'] } })).status).toBe(200);
  });

  it('feuille de route : jalons, dépendances sans cycle, déplacement des dates', async () => {
    const admin = await login(ADMIN);
    const mk = async (name: string, startDate: string, endDate: string) =>
      (await json<{ id: string }>(await call(BASE, { method: 'POST', cookie: admin, body: { name, startDate, endDate } }))).id;
    const audit = await mk('Audit', '2026-10-01', '2026-11-15');
    const migration = await mk('Migration', '2026-11-10', '2027-03-31');

    let p = await json<ProjectDetail>(await call(`${BASE}/${migration}/milestones`, { method: 'POST', cookie: admin, body: { label: 'Bascule', date: '2027-03-15' } }));
    expect(p.milestones).toEqual([{ id: expect.any(String), label: 'Bascule', date: '2027-03-15', done: false }]);
    p = await json<ProjectDetail>(await call(`${BASE}/${migration}/milestones/${p.milestones[0].id}`, { method: 'PATCH', cookie: admin, body: { done: true } }));
    expect(p.milestones[0].done).toBe(true);

    p = await json<ProjectDetail>(await call(`${BASE}/${migration}/dependencies`, { method: 'PUT', cookie: admin, body: { dependsOn: [audit] } }));
    expect(p.dependsOn).toEqual([{ id: audit, name: 'Audit', endDate: '2026-11-15' }]);
    const cycle = await call(`${BASE}/${audit}/dependencies`, { method: 'PUT', cookie: admin, body: { dependsOn: [migration] } });
    expect(cycle.status).toBe(409);
    expect((await call(`${BASE}/${audit}/dependencies`, { method: 'PUT', cookie: admin, body: { dependsOn: [audit] } })).status).toBe(400);

    // Déplacement depuis la frise : PATCH des dates.
    await call(`${BASE}/${migration}`, { method: 'PATCH', cookie: admin, body: { startDate: '2026-11-16', endDate: '2027-04-06' } });
    const road = await json<RoadmapProject[]>(await call(`${BASE}/roadmap`, { cookie: admin }));
    expect(road.map((r) => [r.name, r.startDate, r.endDate, r.dependsOn.length, r.milestones.length])).toEqual([
      ['Audit', '2026-10-01', '2026-11-15', 0, 0],
      ['Migration', '2026-11-16', '2027-04-06', 1, 1],
    ]);
    expect((await call(`${BASE}/${migration}`, { method: 'PATCH', cookie: admin, body: { endDate: '2026-11-01' } })).status).toBe(400);

    // Suppression du prédécesseur : la dépendance disparaît.
    await call(`${BASE}/${audit}`, { method: 'DELETE', cookie: admin });
    expect((await json<ProjectDetail>(await call(`${BASE}/${migration}`, { cookie: admin }))).dependsOn).toEqual([]);
  });

  it('plan de charge : prévu par mois, réel des CRA rattachés, absences, jours ouvrés', async () => {
    const admin = await login(ADMIN);
    const { id } = await json<{ id: string }>(await call(BASE, { method: 'POST', cookie: admin, body: { name: 'Refonte Beta', startDate: '2026-11-01', endDate: '2027-02-28', status: 'EN_COURS' } }));
    await call(`${BASE}/${id}/missions`, { method: 'PUT', cookie: admin, body: { missionIds: ['m-beta'] } });

    // CRA de novembre : 3 j sur Beta (projet), 1 j sur Alpha (hors projet, validation client en attente), 1 j de congé.
    const cookie = await login(CONSULTANT);
    await call(`/api/timesheets/${MONTH}`, {
      method: 'PUT',
      cookie,
      body: {
        entries: [
          ...['2026-11-02', '2026-11-03', '2026-11-04'].map((date) => ({ date, activityId: 'a-beta-dev', quantity: 1 })),
          { date: '2026-11-05', activityId: 'a-alpha-dev', quantity: 1 },
          { date: '2026-11-06', activityId: 'abs-cp', quantity: 1 },
        ],
      },
    });
    await call(`/api/timesheets/${MONTH}/submit`, { method: 'POST', cookie });

    const put = (month: string, days: number) => call(`${BASE}/capacity`, { method: 'PUT', cookie: admin, body: { projectId: id, userId: 'u-jd', month, days } });
    expect((await put('2026-11', 18)).status).toBe(200);
    expect((await put('2026-12', 10.5)).status).toBe(200);
    expect((await put('2026-12', 0.3)).status).toBe(400);
    expect((await call(`${BASE}/capacity`, { method: 'PUT', cookie: admin, body: { projectId: id, userId: 'inconnu', month: '2026-12', days: 2 } })).status).toBe(400);

    const view = await json<CapacityView>(await call(`${BASE}/capacity?from=2026-11&months=3`, { cookie: admin }));
    expect(view.months).toEqual([{ month: '2026-11', workingDays: 20 }, { month: '2026-12', workingDays: 22 }, { month: '2027-01', workingDays: 20 }]); // 1er janvier férié
    expect(view.projects.map((p) => p.name)).toEqual(['Refonte Beta']);
    const jd = view.consultants.find((c) => c.id === 'u-jd')!;
    expect(jd.absences).toEqual({ '2026-11': 1 });
    expect(jd.otherReal).toEqual({ '2026-11': 1 });
    expect(jd.rows).toEqual([{ projectId: id, project: 'Refonte Beta', status: 'EN_COURS', planned: { '2026-11': 18, '2026-12': 10.5 }, real: { '2026-11': 3 } }]);

    // 0 supprime l'affectation.
    await put('2026-12', 0);
    const after = await json<CapacityView>(await call(`${BASE}/capacity?from=2026-12&months=1`, { cookie: admin }));
    expect(after.consultants.find((c) => c.id === 'u-jd')!.rows).toEqual([]);
  });
});
