import {
  budgetCurve,
  budgetLines,
  consumedPct,
  internalAmount,
  projectAlerts,
  totals,
  type BudgetLine,
  type BudgetLineInput,
  type InternalRealRow,
  type Project,
  type ProjectCost,
  type ProjectDetail,
  type ProjectInput,
  type ProjectSummary,
} from '../../../../shared/projets';
import { createsCycle, type RoadmapProject } from '../../../../shared/feuille-de-route';
import { workingDates, type HolidayRegion } from '../../../../shared/holidays';
import { monthsBetween } from '../../../../shared/projets';
import { isValidDays, type CapacityConsultant, type CapacityView } from '../../../../shared/plan-de-charge';
import { addMonths } from '../../../../shared/dates';
import { nowIso } from '../../core/clock';
import { newId } from '../../core/crypto';
import { fail } from '../../core/errors';

export interface ProjectCtx {
  db: D1Database;
  today: string;
  userId: string;
}

const COLUMNS = `p.id, p.name, p.client_id AS clientId, c.name AS client, p.lead_id AS leadId, u.name AS lead, p.kind, p.status, p.weather,
  p.progress, p.start_date AS startDate, p.end_date AS endDate, p.description, p.value, p.risk, p.updated_at AS updatedAt`;
const FROM = 'FROM projects p LEFT JOIN clients c ON c.id = p.client_id LEFT JOIN users u ON u.id = p.lead_id';

// ---------------------------------------------------------------- Lecture

/** Réel interne de projets : jours des CRA validés ou clôturés sur leurs missions, par consultant et par mois. */
async function internalReal(db: D1Database, projectIds: string[]): Promise<(InternalRealRow & { projectId: string })[]> {
  if (!projectIds.length) return [];
  const { results } = await db
    .prepare(
      `SELECT pm.project_id AS projectId, m.id AS missionId, m.label AS mission, m.tjm AS tjm, u.name AS consultant, t.month AS month, SUM(e.quantity) AS days
       FROM project_missions pm
       JOIN missions m ON m.id = pm.mission_id
       JOIN activities a ON a.mission_id = m.id
       JOIN entries e ON e.activity_id = a.id
       JOIN timesheets t ON t.id = e.timesheet_id AND t.status IN ('VALIDE', 'CLOTURE')
       JOIN users u ON u.id = t.consultant_id
       WHERE pm.project_id IN (${projectIds.map(() => '?').join(',')})
       GROUP BY pm.project_id, m.id, u.id, t.month
       ORDER BY t.month, u.name`,
    )
    .bind(...projectIds)
    .all<InternalRealRow & { projectId: string }>();
  return results;
}

async function linesOf(db: D1Database, projectIds: string[]): Promise<(BudgetLine & { projectId: string })[]> {
  if (!projectIds.length) return [];
  const { results } = await db
    .prepare(
      `SELECT id, project_id AS projectId, category, label, budget, committed, remaining FROM budget_lines
       WHERE project_id IN (${projectIds.map(() => '?').join(',')}) ORDER BY position, created_at`,
    )
    .bind(...projectIds)
    .all<BudgetLine & { projectId: string }>();
  return results;
}

async function costsOf(db: D1Database, projectIds: string[]): Promise<(ProjectCost & { projectId: string })[]> {
  if (!projectIds.length) return [];
  const { results } = await db
    .prepare(
      `SELECT id, project_id AS projectId, line_id AS lineId, date, label, reference, amount FROM project_costs
       WHERE project_id IN (${projectIds.map(() => '?').join(',')}) ORDER BY date DESC, created_at DESC`,
    )
    .bind(...projectIds)
    .all<ProjectCost & { projectId: string }>();
  return results;
}

function summarize(p: Project, lines: BudgetLine[], internal: InternalRealRow[], costs: ProjectCost[]) {
  const views = budgetLines(lines, internal, costs);
  const t = totals(views);
  const alerts = projectAlerts(t, p.progress, p.status, {
    missingTjm: internal.some((r) => r.tjm == null && r.days > 0),
    offBudget: views.some((l) => l.synthetic),
  });
  return { views, summary: { ...p, totals: t, consumedPct: consumedPct(t), alerts } satisfies ProjectSummary };
}

export async function listProjects(ctx: ProjectCtx): Promise<ProjectSummary[]> {
  const { results } = await ctx.db.prepare(`SELECT ${COLUMNS} ${FROM} ORDER BY CASE p.status WHEN 'CLOS' THEN 1 ELSE 0 END, p.end_date, p.name`).all<Project>();
  const ids = results.map((p) => p.id);
  const [lines, internal, costs] = await Promise.all([linesOf(ctx.db, ids), internalReal(ctx.db, ids), costsOf(ctx.db, ids)]);
  return results.map(
    (p) => summarize(p, lines.filter((l) => l.projectId === p.id), internal.filter((r) => r.projectId === p.id), costs.filter((c) => c.projectId === p.id)).summary,
  );
}

async function requireProject(db: D1Database, id: string): Promise<Project> {
  const p = await db.prepare(`SELECT ${COLUMNS} ${FROM} WHERE p.id = ?`).bind(id).first<Project>();
  if (!p) throw fail(404, 'Projet introuvable');
  return p;
}

export async function getProject(ctx: ProjectCtx, id: string): Promise<ProjectDetail> {
  const p = await requireProject(ctx.db, id);
  const [lines, internal, costs, missions, milestones, deps] = await Promise.all([
    linesOf(ctx.db, [id]),
    internalReal(ctx.db, [id]),
    costsOf(ctx.db, [id]),
    ctx.db
      .prepare(
        `SELECT m.id, m.label, u.name AS consultant, m.tjm FROM project_missions pm JOIN missions m ON m.id = pm.mission_id
         JOIN users u ON u.id = m.consultant_id WHERE pm.project_id = ? ORDER BY m.label`,
      )
      .bind(id)
      .all<{ id: string; label: string; consultant: string; tjm: number | null }>(),
    ctx.db.prepare('SELECT id, label, date, done FROM project_milestones WHERE project_id = ? ORDER BY date').bind(id).all<{ id: string; label: string; date: string; done: number }>(),
    ctx.db
      .prepare('SELECT p.id, p.name, p.end_date AS endDate FROM project_dependencies d JOIN projects p ON p.id = d.depends_on_id WHERE d.project_id = ? ORDER BY p.end_date')
      .bind(id)
      .all<{ id: string; name: string; endDate: string }>(),
  ]);
  const { views, summary } = summarize(p, lines, internal, costs);
  const byMonth = new Map<string, number>();
  for (const r of internal) byMonth.set(r.month, (byMonth.get(r.month) ?? 0) + internalAmount(r));
  for (const c of costs) byMonth.set(c.date.slice(0, 7), (byMonth.get(c.date.slice(0, 7)) ?? 0) + c.amount);
  return {
    ...summary,
    missions: missions.results,
    lines: views,
    costs: costs.map(({ projectId: _p, ...c }) => c),
    curve: budgetCurve(p.startDate, p.endDate, ctx.today, summary.totals.budget, byMonth, summary.totals.landing),
    milestones: milestones.results.map((m) => ({ ...m, done: !!m.done })),
    dependsOn: deps.results,
  };
}

/** Feuille de route : tous les projets avec jalons et prédécesseurs. */
export async function roadmap(ctx: ProjectCtx): Promise<RoadmapProject[]> {
  const [projects, milestones, deps] = await Promise.all([
    ctx.db.prepare(`SELECT ${COLUMNS} ${FROM} ORDER BY p.start_date, p.name`).all<Project>(),
    ctx.db.prepare('SELECT id, project_id AS projectId, label, date, done FROM project_milestones ORDER BY date').all<{ id: string; projectId: string; label: string; date: string; done: number }>(),
    ctx.db.prepare('SELECT project_id AS projectId, depends_on_id AS dependsOnId FROM project_dependencies').all<{ projectId: string; dependsOnId: string }>(),
  ]);
  return projects.results.map((p) => ({
    id: p.id, name: p.name, client: p.client, lead: p.lead, kind: p.kind, status: p.status, weather: p.weather, progress: p.progress,
    startDate: p.startDate, endDate: p.endDate,
    milestones: milestones.results.filter((m) => m.projectId === p.id).map((m) => ({ id: m.id, label: m.label, date: m.date, done: !!m.done })),
    dependsOn: deps.results.filter((d) => d.projectId === p.id).map((d) => d.dependsOnId),
  }));
}

// ---------------------------------------------------------------- Jalons et dépendances

export async function addMilestone(ctx: ProjectCtx, id: string, m: { label: string; date: string }): Promise<ProjectDetail> {
  await requireProject(ctx.db, id);
  await ctx.db.prepare('INSERT INTO project_milestones (id, project_id, label, date) VALUES (?, ?, ?, ?)').bind(newId(), id, m.label, m.date).run();
  return getProject(ctx, id);
}

export async function updateMilestone(ctx: ProjectCtx, id: string, milestoneId: string, patch: { label?: string; date?: string; done?: boolean }): Promise<ProjectDetail> {
  const cols: [string, unknown][] = [];
  if (patch.label !== undefined) cols.push(['label', patch.label]);
  if (patch.date !== undefined) cols.push(['date', patch.date]);
  if (patch.done !== undefined) cols.push(['done', patch.done ? 1 : 0]);
  if (cols.length) {
    const r = await ctx.db
      .prepare(`UPDATE project_milestones SET ${cols.map(([c]) => `${c} = ?`).join(', ')} WHERE id = ? AND project_id = ?`)
      .bind(...cols.map(([, v]) => v), milestoneId, id)
      .run();
    if (!r.meta.changes) throw fail(404, 'Jalon introuvable');
  }
  return getProject(ctx, id);
}

export async function deleteMilestone(ctx: ProjectCtx, id: string, milestoneId: string): Promise<ProjectDetail> {
  const r = await ctx.db.prepare('DELETE FROM project_milestones WHERE id = ? AND project_id = ?').bind(milestoneId, id).run();
  if (!r.meta.changes) throw fail(404, 'Jalon introuvable');
  return getProject(ctx, id);
}

/** Prédécesseurs : remplace la liste ; refuse un projet inconnu ou une dépendance circulaire. */
export async function setDependencies(ctx: ProjectCtx, id: string, dependsOn: string[]): Promise<ProjectDetail> {
  await requireProject(ctx.db, id);
  const unique = [...new Set(dependsOn)];
  if (unique.includes(id)) throw fail(400, 'Un projet ne peut pas dépendre de lui-même');
  if (unique.length) {
    const known = await ctx.db.prepare(`SELECT id, name FROM projects WHERE id IN (${unique.map(() => '?').join(',')})`).bind(...unique).all<{ id: string; name: string }>();
    if (known.results.length !== unique.length) throw fail(400, 'Projet inconnu');
    const { results } = await ctx.db.prepare('SELECT project_id AS projectId, depends_on_id AS dependsOnId FROM project_dependencies WHERE project_id <> ?').bind(id).all<{ projectId: string; dependsOnId: string }>();
    const cyclic = known.results.filter((d) => createsCycle(results, id, d.id));
    if (cyclic.length) throw fail(409, 'Dépendance circulaire', { details: cyclic.map((d) => `${d.name} dépend déjà de ce projet`) });
  }
  await ctx.db.batch([
    ctx.db.prepare('DELETE FROM project_dependencies WHERE project_id = ?').bind(id),
    ...unique.map((d) => ctx.db.prepare('INSERT INTO project_dependencies (project_id, depends_on_id) VALUES (?, ?)').bind(id, d)),
  ]);
  return getProject(ctx, id);
}

// ---------------------------------------------------------------- Écriture

async function checkRefs(db: D1Database, input: Partial<ProjectInput>): Promise<void> {
  if (input.clientId && !(await db.prepare('SELECT 1 FROM clients WHERE id = ?').bind(input.clientId).first())) throw fail(400, 'Client inconnu');
  if (input.leadId && !(await db.prepare('SELECT 1 FROM users WHERE id = ?').bind(input.leadId).first())) throw fail(400, 'Chef de projet inconnu');
}

export async function createProject(ctx: ProjectCtx, input: ProjectInput): Promise<string> {
  await checkRefs(ctx.db, input);
  const id = newId();
  await ctx.db
    .prepare(
      `INSERT INTO projects (id, name, client_id, lead_id, kind, status, weather, progress, start_date, end_date, description, value, risk, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(id, input.name, input.clientId, input.leadId, input.kind, input.status, input.weather, input.progress, input.startDate, input.endDate, input.description, input.value, input.risk, ctx.userId)
    .run();
  return id;
}

const FIELDS: Record<keyof ProjectInput, string> = {
  name: 'name', clientId: 'client_id', leadId: 'lead_id', kind: 'kind', status: 'status', weather: 'weather',
  progress: 'progress', startDate: 'start_date', endDate: 'end_date', description: 'description', value: 'value', risk: 'risk',
};

export async function updateProject(ctx: ProjectCtx, id: string, patch: Partial<ProjectInput>): Promise<ProjectDetail> {
  const cur = await requireProject(ctx.db, id);
  await checkRefs(ctx.db, patch);
  const start = patch.startDate ?? cur.startDate;
  const end = patch.endDate ?? cur.endDate;
  if (end < start) throw fail(400, 'La fin doit être postérieure au début');
  const keys = (Object.keys(patch) as (keyof ProjectInput)[]).filter((k) => patch[k] !== undefined);
  if (keys.length) {
    await ctx.db
      .prepare(`UPDATE projects SET ${keys.map((k) => `${FIELDS[k]} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
      .bind(...keys.map((k) => patch[k] ?? null), nowIso(), id)
      .run();
  }
  return getProject(ctx, id);
}

export async function deleteProject(ctx: ProjectCtx, id: string): Promise<void> {
  await requireProject(ctx.db, id);
  // project_costs référence budget_lines : on les supprime d'abord, le reste suit en cascade.
  await ctx.db.batch([
    ctx.db.prepare('DELETE FROM project_costs WHERE project_id = ?').bind(id),
    ctx.db.prepare('DELETE FROM projects WHERE id = ?').bind(id),
  ]);
}

/** Missions rattachées : remplace la liste. Une mission déjà rattachée à un autre projet est refusée. */
export async function setMissions(ctx: ProjectCtx, id: string, missionIds: string[]): Promise<ProjectDetail> {
  await requireProject(ctx.db, id);
  const unique = [...new Set(missionIds)];
  if (unique.length) {
    const ph = unique.map(() => '?').join(',');
    const known = await ctx.db.prepare(`SELECT id FROM missions WHERE id IN (${ph})`).bind(...unique).all<{ id: string }>();
    if (known.results.length !== unique.length) throw fail(400, 'Mission inconnue');
    const taken = await ctx.db
      .prepare(`SELECT m.label, p.name FROM project_missions pm JOIN missions m ON m.id = pm.mission_id JOIN projects p ON p.id = pm.project_id WHERE pm.mission_id IN (${ph}) AND pm.project_id <> ?`)
      .bind(...unique, id)
      .all<{ label: string; name: string }>();
    if (taken.results.length) throw fail(409, 'Mission déjà rattachée à un autre projet', { details: taken.results.map((t) => `${t.label} → ${t.name}`) });
  }
  await ctx.db.batch([
    ctx.db.prepare('DELETE FROM project_missions WHERE project_id = ?').bind(id),
    ...unique.map((m) => ctx.db.prepare('INSERT INTO project_missions (project_id, mission_id) VALUES (?, ?)').bind(id, m)),
    ctx.db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').bind(nowIso(), id),
  ]);
  return getProject(ctx, id);
}

async function requireLine(db: D1Database, projectId: string, lineId: string): Promise<void> {
  if (!(await db.prepare('SELECT 1 FROM budget_lines WHERE id = ? AND project_id = ?').bind(lineId, projectId).first())) throw fail(404, 'Ligne budgétaire introuvable');
}

export async function addLine(ctx: ProjectCtx, id: string, l: BudgetLineInput): Promise<ProjectDetail> {
  await requireProject(ctx.db, id);
  const pos = await ctx.db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS n FROM budget_lines WHERE project_id = ?').bind(id).first<{ n: number }>();
  await ctx.db
    .prepare('INSERT INTO budget_lines (id, project_id, category, label, budget, committed, remaining, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(newId(), id, l.category, l.label, l.budget, l.committed, l.remaining, pos?.n ?? 0)
    .run();
  return getProject(ctx, id);
}

export async function updateLine(ctx: ProjectCtx, id: string, lineId: string, patch: Partial<BudgetLineInput>): Promise<ProjectDetail> {
  await requireLine(ctx.db, id, lineId);
  const cols: Record<keyof BudgetLineInput, string> = { category: 'category', label: 'label', budget: 'budget', committed: 'committed', remaining: 'remaining' };
  const keys = (Object.keys(patch) as (keyof BudgetLineInput)[]).filter((k) => patch[k] !== undefined);
  if (keys.length) {
    await ctx.db
      .prepare(`UPDATE budget_lines SET ${keys.map((k) => `${cols[k]} = ?`).join(', ')} WHERE id = ?`)
      .bind(...keys.map((k) => patch[k] ?? null), lineId)
      .run();
  }
  return getProject(ctx, id);
}

export async function deleteLine(ctx: ProjectCtx, id: string, lineId: string): Promise<ProjectDetail> {
  await requireLine(ctx.db, id, lineId);
  const used = await ctx.db.prepare('SELECT COUNT(*) AS n FROM project_costs WHERE line_id = ?').bind(lineId).first<{ n: number }>();
  if (used?.n) throw fail(409, 'Cette ligne porte des dépenses : supprimez-les d’abord');
  await ctx.db.prepare('DELETE FROM budget_lines WHERE id = ?').bind(lineId).run();
  return getProject(ctx, id);
}

export async function addCost(ctx: ProjectCtx, id: string, c: Omit<ProjectCost, 'id'>): Promise<ProjectDetail> {
  await requireLine(ctx.db, id, c.lineId);
  await ctx.db
    .prepare('INSERT INTO project_costs (id, project_id, line_id, date, label, reference, amount, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(newId(), id, c.lineId, c.date, c.label, c.reference, c.amount, ctx.userId)
    .run();
  return getProject(ctx, id);
}

export async function deleteCost(ctx: ProjectCtx, id: string, costId: string): Promise<ProjectDetail> {
  const r = await ctx.db.prepare('DELETE FROM project_costs WHERE id = ? AND project_id = ?').bind(costId, id).run();
  if (!r.meta.changes) throw fail(404, 'Dépense introuvable');
  return getProject(ctx, id);
}

// ---------------------------------------------------------------- Plan de charge

/** Grille consultants × mois : prévu par projet, réel des CRA, absences, jours ouvrés. */
export async function capacity(ctx: ProjectCtx, region: HolidayRegion, from: string, count: number): Promise<CapacityView> {
  const to = addMonths(from, count - 1);
  const months = monthsBetween(`${from}-01`, `${to}-01`);
  const [users, plans, real, absences, projects] = await Promise.all([
    ctx.db
      .prepare(
        `SELECT id, name FROM users WHERE (role = 'consultant' AND active = 1)
           OR id IN (SELECT user_id FROM capacity_plans WHERE month BETWEEN ? AND ?) ORDER BY name`,
      )
      .bind(from, to)
      .all<{ id: string; name: string }>(),
    ctx.db
      .prepare(
        `SELECT cp.user_id AS userId, cp.project_id AS projectId, p.name AS project, p.status, cp.month, cp.days
         FROM capacity_plans cp JOIN projects p ON p.id = cp.project_id WHERE cp.month BETWEEN ? AND ?`,
      )
      .bind(from, to)
      .all<{ userId: string; projectId: string; project: string; status: string; month: string; days: number }>(),
    ctx.db
      .prepare(
        `SELECT t.consultant_id AS userId, pm.project_id AS projectId, p.name AS project, p.status, t.month, SUM(e.quantity) AS days
         FROM entries e
         JOIN timesheets t ON t.id = e.timesheet_id AND t.status IN ('SOUMIS', 'VALIDE', 'CLOTURE')
         JOIN activities a ON a.id = e.activity_id AND a.kind = 'travail'
         LEFT JOIN project_missions pm ON pm.mission_id = a.mission_id
         LEFT JOIN projects p ON p.id = pm.project_id
         WHERE t.month BETWEEN ? AND ?
         GROUP BY t.consultant_id, pm.project_id, t.month`,
      )
      .bind(from, to)
      .all<{ userId: string; projectId: string | null; project: string | null; status: string | null; month: string; days: number }>(),
    ctx.db
      .prepare(
        `SELECT t.consultant_id AS userId, t.month, SUM(e.quantity) AS days
         FROM entries e JOIN timesheets t ON t.id = e.timesheet_id JOIN activities a ON a.id = e.activity_id AND a.kind = 'absence'
         WHERE t.month BETWEEN ? AND ? GROUP BY t.consultant_id, t.month`,
      )
      .bind(from, to)
      .all<{ userId: string; month: string; days: number }>(),
    ctx.db.prepare(`SELECT id, name FROM projects WHERE status <> 'CLOS' ORDER BY name`).all<{ id: string; name: string }>(),
  ]);

  const consultants: CapacityConsultant[] = users.results.map((u) => {
    const rows = new Map<string, CapacityConsultant['rows'][number]>();
    const row = (projectId: string, project: string, status: string) => {
      let r = rows.get(projectId);
      if (!r) rows.set(projectId, (r = { projectId, project, status, planned: {}, real: {} }));
      return r;
    };
    for (const p of plans.results.filter((x) => x.userId === u.id)) row(p.projectId, p.project, p.status).planned[p.month] = p.days;
    const otherReal: Record<string, number> = {};
    for (const r of real.results.filter((x) => x.userId === u.id)) {
      if (r.projectId) row(r.projectId, r.project!, r.status!).real[r.month] = r.days;
      else otherReal[r.month] = (otherReal[r.month] ?? 0) + r.days;
    }
    const abs: Record<string, number> = {};
    for (const a of absences.results.filter((x) => x.userId === u.id)) abs[a.month] = a.days;
    return { id: u.id, name: u.name, absences: abs, otherReal, rows: [...rows.values()].sort((a, b) => a.project.localeCompare(b.project)) };
  });

  return {
    months: months.map((month) => ({ month, workingDays: workingDates(month, region).length })),
    consultants,
    projects: projects.results,
  };
}

/** Jours prévus pour un consultant sur un projet un mois donné ; 0 supprime l'affectation. */
export async function setCapacity(ctx: ProjectCtx, input: { projectId: string; userId: string; month: string; days: number }): Promise<void> {
  if (!isValidDays(input.days)) throw fail(400, 'Jours invalides (0 à 31, par demi-journée)');
  await requireProject(ctx.db, input.projectId);
  if (!(await ctx.db.prepare('SELECT 1 FROM users WHERE id = ?').bind(input.userId).first())) throw fail(400, 'Consultant inconnu');
  if (input.days === 0) {
    await ctx.db.prepare('DELETE FROM capacity_plans WHERE project_id = ? AND user_id = ? AND month = ?').bind(input.projectId, input.userId, input.month).run();
    return;
  }
  await ctx.db
    .prepare(
      `INSERT INTO capacity_plans (project_id, user_id, month, days, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (project_id, user_id, month) DO UPDATE SET days = excluded.days, updated_at = excluded.updated_at`,
    )
    .bind(input.projectId, input.userId, input.month, input.days, nowIso())
    .run();
}
