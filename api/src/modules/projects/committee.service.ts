import { addDays } from '../../../../shared/feuille-de-route';
import { riskOrder, type CommitteeReport } from '../../../../shared/comite';
import type { ProjectCtx } from './projects.service';
import { listProjects } from './projects.service';
import { history, listRequests } from './requests.service';

/**
 * Synthèse pour le comité : portefeuille en cours (budget, réel, atterrissage, météo, alertes),
 * jalons en retard et à venir sur `days` jours, demandes ouvertes, décisions des `days` derniers jours.
 */
export async function committeeReport(ctx: ProjectCtx, days = 30): Promise<CommitteeReport> {
  const since = addDays(ctx.today, -days);
  const until = addDays(ctx.today, days);
  const [projects, requests, decisions, milestones] = await Promise.all([
    listProjects(ctx),
    listRequests(ctx),
    history(ctx, { since, limit: 200 }),
    ctx.db
      .prepare(
        `SELECT m.project_id AS projectId, p.name AS project, m.label, m.date FROM project_milestones m JOIN projects p ON p.id = m.project_id
         WHERE m.done = 0 AND p.status <> 'CLOS' AND m.date <= ? ORDER BY m.date`,
      )
      .bind(until)
      .all<{ projectId: string; project: string; label: string; date: string }>(),
  ]);
  const active = projects.filter((p) => p.status !== 'CLOS');
  const weather = { SOLEIL: 0, NUAGES: 0, ORAGE: 0 };
  for (const p of active) weather[p.weather]++;
  return {
    date: ctx.today,
    days,
    totals: {
      projects: active.length,
      budget: active.reduce((n, p) => n + p.totals.budget, 0),
      real: active.reduce((n, p) => n + p.totals.real, 0),
      landing: active.reduce((n, p) => n + p.totals.landing, 0),
    },
    weather,
    projects: active
      .map((p) => ({
        id: p.id, name: p.name, client: p.client, lead: p.lead, kind: p.kind, status: p.status, weather: p.weather, progress: p.progress,
        endDate: p.endDate, budget: p.totals.budget, real: p.totals.real, landing: p.totals.landing, consumedPct: p.consumedPct, alerts: p.alerts,
      }))
      .sort(riskOrder),
    milestones: milestones.results.map((m) => ({ ...m, late: m.date < ctx.today })),
    requests: requests.filter((r) => r.status === 'NOUVELLE' || r.status === 'A_L_ETUDE'),
    decisions: decisions.filter((d) => d.action !== 'MODIFICATION'),
  };
}
