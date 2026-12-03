import { priorityScore, type ProjectRequest, type ProjectRequestInput, type RequestAction, type RequestEvent, type RequestStatus } from '../../../../shared/arbitrage';
import { nowIso } from '../../core/clock';
import { newId } from '../../core/crypto';
import { fail } from '../../core/errors';
import type { ProjectCtx } from './projects.service';

type Row = Omit<ProjectRequest, 'score'>;

const COLUMNS = `r.id, r.title, r.client_id AS clientId, c.name AS client, r.requester, r.description, r.kind, r.estimated_budget AS estimatedBudget,
  r.wished_start AS wishedStart, r.value, r.urgency, r.risk, r.status, r.decision_note AS decisionNote, r.project_id AS projectId,
  r.created_at AS createdAt, r.decided_at AS decidedAt`;
const FROM = 'FROM project_requests r LEFT JOIN clients c ON c.id = r.client_id';

const withScore = (r: Row): ProjectRequest => ({ ...r, score: priorityScore(r.value, r.urgency, r.risk) });

function event(ctx: ProjectCtx, r: { id: string; title: string }, action: RequestAction, note: string | null = null, projectId: string | null = null): D1PreparedStatement {
  return ctx.db
    .prepare('INSERT INTO project_request_events (id, request_id, request_title, action, note, project_id, actor_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(newId(), r.id, r.title, action, note, projectId, ctx.userId, nowIso());
}

/** Historique des arbitrages, du plus récent au plus ancien ; `since` (YYYY-MM-DD) limite la période. */
export async function history(ctx: ProjectCtx, opts: { since?: string; limit?: number } = {}): Promise<RequestEvent[]> {
  const { results } = await ctx.db
    .prepare(
      `SELECT e.id, e.request_id AS requestId, e.request_title AS requestTitle, e.action, e.note, e.project_id AS projectId, u.name AS actor, e.created_at AS createdAt
       FROM project_request_events e LEFT JOIN users u ON u.id = e.actor_id
       WHERE e.created_at >= ? ORDER BY e.created_at DESC, e.rowid DESC LIMIT ?`,
    )
    .bind(opts.since ?? '0000', opts.limit ?? 100)
    .all<RequestEvent>();
  return results;
}

/** Demandes, les plus prioritaires d'abord ; les décidées après les ouvertes. */
export async function listRequests(ctx: ProjectCtx): Promise<ProjectRequest[]> {
  const { results } = await ctx.db.prepare(`SELECT ${COLUMNS} ${FROM}`).all<Row>();
  const open = (s: RequestStatus) => (s === 'NOUVELLE' || s === 'A_L_ETUDE' ? 0 : 1);
  return results.map(withScore).sort((a, b) => open(a.status) - open(b.status) || b.score - a.score || a.createdAt.localeCompare(b.createdAt));
}

async function requireRequest(db: D1Database, id: string): Promise<ProjectRequest> {
  const r = await db.prepare(`SELECT ${COLUMNS} ${FROM} WHERE r.id = ?`).bind(id).first<Row>();
  if (!r) throw fail(404, 'Demande introuvable');
  return withScore(r);
}

async function checkClient(db: D1Database, clientId: string | null | undefined): Promise<void> {
  if (clientId && !(await db.prepare('SELECT 1 FROM clients WHERE id = ?').bind(clientId).first())) throw fail(400, 'Client inconnu');
}

export async function createRequest(ctx: ProjectCtx, input: ProjectRequestInput): Promise<ProjectRequest> {
  await checkClient(ctx.db, input.clientId);
  const id = newId();
  await ctx.db
    .prepare(
      `INSERT INTO project_requests (id, title, client_id, requester, description, kind, estimated_budget, wished_start, value, urgency, risk, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(id, input.title, input.clientId, input.requester, input.description, input.kind, input.estimatedBudget, input.wishedStart, input.value, input.urgency, input.risk, ctx.userId)
    .run();
  await event(ctx, { id, title: input.title }, 'CREATION').run();
  return requireRequest(ctx.db, id);
}

const FIELDS: Record<keyof ProjectRequestInput, string> = {
  title: 'title', clientId: 'client_id', requester: 'requester', description: 'description', kind: 'kind',
  estimatedBudget: 'estimated_budget', wishedStart: 'wished_start', value: 'value', urgency: 'urgency', risk: 'risk',
};

/** Modification d'une demande encore ouverte. */
export async function updateRequest(ctx: ProjectCtx, id: string, patch: Partial<ProjectRequestInput>): Promise<ProjectRequest> {
  const cur = await requireRequest(ctx.db, id);
  if (cur.status === 'ACCEPTEE' || cur.status === 'REFUSEE') throw fail(409, 'Demande déjà arbitrée');
  await checkClient(ctx.db, patch.clientId);
  const keys = (Object.keys(patch) as (keyof ProjectRequestInput)[]).filter((k) => patch[k] !== undefined);
  if (keys.length) {
    await ctx.db
      .prepare(`UPDATE project_requests SET ${keys.map((k) => `${FIELDS[k]} = ?`).join(', ')} WHERE id = ?`)
      .bind(...keys.map((k) => patch[k] ?? null), id)
      .run();
    await event(ctx, { id, title: patch.title ?? cur.title }, 'MODIFICATION').run();
  }
  return requireRequest(ctx.db, id);
}

/** Décision : à l'étude, refusée (motif obligatoire) ou rouverte. L'acceptation passe par acceptRequest. */
export async function decideRequest(ctx: ProjectCtx, id: string, status: 'NOUVELLE' | 'A_L_ETUDE' | 'REFUSEE', note: string | null): Promise<ProjectRequest> {
  const cur = await requireRequest(ctx.db, id);
  if (cur.status === 'ACCEPTEE') throw fail(409, 'Demande déjà acceptée : le projet existe');
  if (status === 'REFUSEE' && !note?.trim()) throw fail(400, 'Motif du refus obligatoire');
  const decided = status === 'REFUSEE';
  const action: RequestAction = status === 'REFUSEE' ? 'REFUS' : status === 'A_L_ETUDE' ? 'ETUDE' : 'REOUVERTURE';
  await ctx.db.batch([
    ctx.db
      .prepare('UPDATE project_requests SET status = ?, decision_note = ?, decided_at = ?, decided_by = ? WHERE id = ?')
      .bind(status, note?.trim() || null, decided ? nowIso() : null, decided ? ctx.userId : null, id),
    event(ctx, cur, action, note?.trim() || null),
  ]);
  return requireRequest(ctx.db, id);
}

/**
 * Acceptation : crée le projet en cadrage (nom, client, nature, valeur, risque), avec une ligne
 * « Budget estimé » si un montant a été donné, et lie la demande au projet.
 */
export async function acceptRequest(ctx: ProjectCtx, id: string, dates: { startDate: string; endDate: string }, note: string | null): Promise<{ projectId: string }> {
  const r = await requireRequest(ctx.db, id);
  if (r.status === 'ACCEPTEE' || r.status === 'REFUSEE') throw fail(409, 'Demande déjà arbitrée');
  if (dates.endDate < dates.startDate) throw fail(400, 'La fin doit être postérieure au début');
  const projectId = newId();
  const now = nowIso();
  await ctx.db.batch([
    ctx.db
      .prepare(
        `INSERT INTO projects (id, name, client_id, kind, status, weather, progress, start_date, end_date, description, value, risk, created_by)
         VALUES (?, ?, ?, ?, 'CADRAGE', 'SOLEIL', 0, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(projectId, r.title, r.clientId, r.kind, dates.startDate, dates.endDate, r.description, r.value, r.risk, ctx.userId),
    ...(r.estimatedBudget > 0
      ? [ctx.db.prepare(`INSERT INTO budget_lines (id, project_id, category, label, budget, committed, remaining, position) VALUES (?, ?, 'INTERNE', 'Budget estimé', ?, 0, NULL, 0)`).bind(newId(), projectId, r.estimatedBudget)]
      : []),
    ctx.db
      .prepare("UPDATE project_requests SET status = 'ACCEPTEE', project_id = ?, decision_note = ?, decided_at = ?, decided_by = ? WHERE id = ?")
      .bind(projectId, note?.trim() || null, now, ctx.userId, id),
    event(ctx, r, 'ACCEPTATION', note?.trim() || null, projectId),
  ]);
  return { projectId };
}

export async function deleteRequest(ctx: ProjectCtx, id: string): Promise<void> {
  const r = await requireRequest(ctx.db, id);
  if (r.status === 'ACCEPTEE') throw fail(409, 'Demande acceptée : supprimez le projet à la place');
  await ctx.db.batch([ctx.db.prepare('DELETE FROM project_requests WHERE id = ?').bind(id), event(ctx, r, 'SUPPRESSION')]);
}
