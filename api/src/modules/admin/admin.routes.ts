import { createRoute } from '@hono/zod-openapi';
import { ACTIVITY_CODE_HINT, ACTIVITY_CODE_RE, activityCode } from '../../../../shared/activity-code';
import type { AdminUser, Client } from '../../../../shared/types';
import { listEvents } from '../../core/audit';
import { nowIso } from '../../core/clock';
import { fail } from '../../core/errors';
import { sendInBackground } from '../../core/mail';
import { EmailSchema, IdSchema, jsonBody, MonthSchema, newRouter, ok, z } from '../../core/router';
import { requireAdmin, requireUser } from '../auth/auth.middleware';
import { loadCompany, saveCompany, saveSettings } from '../settings/settings.repository';
import { AppSettingsSchema, CompanySettingsSchema } from '../settings/settings.schemas';
import { getTimesheetById } from '../timesheets/timesheets.repository';
import { serviceCtx } from '../timesheets/timesheets.routes';
import { timesheetPdf } from '../timesheets/timesheets.service';
import { ActivityLabelsSchema, ClientCreateSchema, ClientFields, ColorSchema, LabelSchema, MissionBodySchema, MissionFields, QualificationSchema, RoleSchema, UserCreateSchema } from './admin.schemas';
import * as svc from './admin.service';
import { searchCompanies } from './companies.service';
import { COMPANY_SOURCE } from '../../../../shared/entreprises';

/** Back-office Orkidea (rôle admin). */
export const adminRoutes = newRouter();
adminRoutes.use('*', requireUser, requireAdmin);

const IdParam = z.object({ id: IdSchema });

// ---------------------------------------------------------------- CRA

adminRoutes.openapi(
  createRoute({
    method: 'get',
    path: '/timesheets',
    tags: ['Admin'],
    summary: 'Tableau de bord du mois',
    request: { query: z.object({ month: MonthSchema }) },
    responses: { 200: ok('Statut de chaque consultant') },
  }),
  async (c) => c.json(await svc.board(await serviceCtx(c), c.req.valid('query').month), 200),
);

adminRoutes.openapi(
  createRoute({
    method: 'get',
    path: '/timesheets/export',
    tags: ['Admin'],
    summary: 'Export CSV du mois (paie / facturation)',
    request: { query: z.object({ month: MonthSchema }) },
    responses: { 200: { description: 'CSV (séparateur ;)', content: { 'text/csv': { schema: z.string() } } } },
  }),
  async (c) => {
    const { month } = c.req.valid('query');
    const csv = await svc.exportMonthCsv(await serviceCtx(c), month);
    return new Response(csv, {
      headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="CRA-${month}.csv"` },
    });
  },
);

adminRoutes.openapi(
  createRoute({
    method: 'post',
    path: '/timesheets/close-validated',
    tags: ['Admin'],
    summary: 'Clôture de tous les CRA validés du mois',
    request: { query: z.object({ month: MonthSchema }) },
    responses: { 200: ok('Nombre de CRA clôturés') },
  }),
  async (c) => c.json({ closed: await svc.closeValidated(await serviceCtx(c), c.get('user'), c.req.valid('query').month) }, 200),
);

adminRoutes.openapi(
  createRoute({ method: 'get', path: '/timesheets/{id}/detail', tags: ['Admin'], summary: 'Détail d’un CRA (saisies, validations, activités)', request: { params: IdParam }, responses: { 200: ok('Détail'), 404: ok('Introuvable') } }),
  async (c) => c.json(await svc.detail(await serviceCtx(c), c.req.valid('param').id), 200),
);

adminRoutes.openapi(
  createRoute({ method: 'post', path: '/timesheets/{id}/close', tags: ['Admin'], summary: 'Clôture d’un CRA validé', request: { params: IdParam }, responses: { 200: ok('Clôturé'), 404: ok('Introuvable'), 409: ok('Non validé') } }),
  async (c) => {
    await svc.close(await serviceCtx(c), c.get('user'), c.req.valid('param').id);
    return c.json({ ok: true }, 200);
  },
);

adminRoutes.openapi(
  createRoute({
    method: 'post',
    path: '/timesheets/{id}/reopen',
    tags: ['Admin'],
    summary: 'Réouverture (retour en brouillon)',
    request: { params: IdParam, body: { required: false, content: { 'application/json': { schema: z.object({ comment: z.string().max(2000).optional() }) } } } },
    responses: { 200: ok('Rouvert'), 404: ok('Introuvable'), 409: ok('Déjà en brouillon') },
  }),
  async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { comment?: unknown };
    const comment = typeof body.comment === 'string' && body.comment.trim() ? body.comment.trim().slice(0, 2000) : null;
    await svc.reopen(await serviceCtx(c), c.get('user'), c.req.valid('param').id, comment);
    return c.json({ ok: true }, 200);
  },
);

adminRoutes.openapi(
  createRoute({ method: 'post', path: '/timesheets/{id}/resend', tags: ['Admin'], summary: 'Relance des valideurs (nouveaux liens)', request: { params: IdParam }, responses: { 200: ok('Relancé') } }),
  async (c) => {
    const mails = await svc.resendValidations(await serviceCtx(c), c.get('user'), c.req.valid('param').id);
    for (const m of mails) sendInBackground(c, m, 'relance validation');
    return c.json({ ok: true, sent: mails.length }, 200);
  },
);

adminRoutes.openapi(
  createRoute({ method: 'get', path: '/timesheets/{id}/events', tags: ['Admin'], summary: 'Historique du CRA', request: { params: IdParam }, responses: { 200: ok('Événements') } }),
  async (c) => {
    const { id } = c.req.valid('param');
    if (!(await getTimesheetById(c.env.DB, id))) throw fail(404, 'CRA introuvable');
    return c.json(await listEvents(c.env.DB, id), 200);
  },
);

adminRoutes.openapi(
  createRoute({
    method: 'get',
    path: '/timesheets/{id}/pdf',
    tags: ['Admin'],
    summary: 'PDF du CRA d’un consultant',
    request: { params: IdParam },
    responses: { 200: { description: 'PDF', content: { 'application/pdf': { schema: z.string() } } }, 404: ok('Introuvable') },
  }),
  async (c) => {
    const row = await getTimesheetById(c.env.DB, c.req.valid('param').id);
    if (!row) throw fail(404, 'CRA introuvable');
    const consultant = await c.env.DB.prepare('SELECT id, name FROM users WHERE id = ?').bind(row.consultant_id).first<{ id: string; name: string }>();
    return timesheetPdf(await serviceCtx(c), consultant!, row);
  },
);

// ---------------------------------------------------------------- Paramétrage

adminRoutes.openapi(
  createRoute({ method: 'get', path: '/settings', tags: ['Admin'], summary: 'Paramétrage (calendrier, soumission)', responses: { 200: ok('Paramétrage') } }),
  async (c) => c.json((await serviceCtx(c)).settings, 200),
);

adminRoutes.openapi(
  createRoute({ method: 'put', path: '/settings', tags: ['Admin'], summary: 'Modification du paramétrage', request: { body: jsonBody(AppSettingsSchema) }, responses: { 200: ok('Enregistré') } }),
  async (c) => {
    const settings = c.req.valid('json');
    await saveSettings(c.env.DB, settings, c.get('user').id);
    return c.json(settings, 200);
  },
);

adminRoutes.openapi(
  createRoute({ method: 'get', path: '/company', tags: ['Admin'], summary: 'Identité d’Orkidea pour les contrats', responses: { 200: ok('Société') } }),
  async (c) => c.json(await loadCompany(c.env.DB), 200),
);

adminRoutes.openapi(
  createRoute({ method: 'put', path: '/company', tags: ['Admin'], summary: 'Modification de l’identité d’Orkidea', request: { body: jsonBody(CompanySettingsSchema) }, responses: { 200: ok('Enregistrée') } }),
  async (c) => {
    const company = c.req.valid('json');
    await saveCompany(c.env.DB, company, c.get('user').id);
    return c.json(company, 200);
  },
);

// ---------------------------------------------------------------- Utilisateurs

const USER_COLUMNS = 'id, email, name, role, active, qualification';


adminRoutes.openapi(
  createRoute({ method: 'get', path: '/users', tags: ['Admin'], summary: 'Utilisateurs', responses: { 200: ok('Liste') } }),
  async (c) => {
    const { results } = await c.env.DB.prepare(`SELECT ${USER_COLUMNS}, last_login_at AS lastLoginAt FROM users ORDER BY name`).all<Omit<AdminUser, 'active'> & { active: number }>();
    return c.json(results.map((u) => ({ ...u, active: !!u.active })), 200);
  },
);

adminRoutes.openapi(
  createRoute({
    method: 'post',
    path: '/users',
    tags: ['Admin'],
    summary: 'Création d’un utilisateur',
    request: { body: jsonBody(UserCreateSchema) },
    responses: { 201: ok('Créé'), 409: ok('Email déjà utilisé') },
  }),
  async (c) => {
    const b = c.req.valid('json');
    if (await svc.emailTaken(c.env.DB, b.email)) throw fail(409, 'Un utilisateur existe déjà avec cet email');
    const id = crypto.randomUUID();
    await svc.userInsertStmt(c.env.DB, id, b).run();
    return c.json({ id }, 201);
  },
);

adminRoutes.openapi(
  createRoute({
    method: 'patch',
    path: '/users/{id}',
    tags: ['Admin'],
    summary: 'Modification / désactivation d’un utilisateur',
    request: { params: IdParam, body: jsonBody(z.object({ email: EmailSchema.optional(), name: LabelSchema.optional(), role: RoleSchema.optional(), active: z.boolean().optional(), qualification: QualificationSchema })) },
    responses: { 200: ok('Modifié'), 404: ok('Introuvable'), 409: ok('Conflit') },
  }),
  async (c) => {
    const { id } = c.req.valid('param');
    const b = c.req.valid('json');
    const me = c.get('user');
    const current = await c.env.DB.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`).bind(id).first<Omit<AdminUser, 'active'> & { active: number }>();
    if (!current) throw fail(404, 'Utilisateur introuvable');
    if (id === me.id && (b.active === false || b.role === 'consultant')) throw fail(409, 'Vous ne pouvez pas retirer vos propres droits d’administration');
    if (b.email && (await svc.emailTaken(c.env.DB, b.email, id))) throw fail(409, 'Un utilisateur existe déjà avec cet email');
    const next = {
      id,
      email: b.email ?? current.email,
      name: b.name ?? current.name,
      role: b.role ?? current.role,
      active: b.active ?? !!current.active,
      qualification: b.qualification === undefined ? current.qualification : b.qualification,
    };
    const stmts = [
      c.env.DB.prepare('UPDATE users SET email = ?, name = ?, role = ?, active = ?, qualification = ? WHERE id = ?').bind(
        next.email,
        next.name,
        next.role,
        next.active ? 1 : 0,
        next.qualification,
        id,
      ),
    ];
    // Désactivation : les sessions ouvertes sont coupées immédiatement.
    if (!next.active) stmts.push(c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id));
    await c.env.DB.batch(stmts);
    return c.json(next satisfies AdminUser, 200);
  },
);

// ---------------------------------------------------------------- Clients

const CLIENT_COLUMNS = svc.CLIENT_COLUMNS;

async function getClient(db: D1Database, id: string): Promise<Client> {
  const row = await db.prepare(`SELECT ${CLIENT_COLUMNS} FROM clients WHERE id = ?`).bind(id).first<Client>();
  if (!row) throw fail(404, 'Client introuvable');
  return row;
}

adminRoutes.openapi(
  createRoute({
    method: 'get',
    path: '/companies',
    tags: ['Admin'],
    summary: 'Recherche d’une entreprise dans les données publiques (Sirene, RNE)',
    description: `Interroge ${COMPANY_SOURCE}. Par nom, SIREN ou SIRET ; 8 résultats au plus.`,
    request: { query: z.object({ q: z.string().trim().min(3, 'Au moins 3 caractères').max(120) }) },
    responses: { 200: ok('Entreprises trouvées') },
  }),
  async (c) => c.json(await searchCompanies(c.req.valid('query').q), 200),
);

adminRoutes.openapi(
  createRoute({
    method: 'get',
    path: '/clients',
    tags: ['Admin'],
    summary: 'Clients',
    description: 'Clients en activité ; `archived=1` liste à la place les clients archivés (avec leur date d’archivage).',
    request: { query: z.object({ archived: z.enum(['0', '1']).optional() }) },
    responses: { 200: ok('Liste') },
  }),
  async (c) => {
    // Par défaut, les clients archivés n'apparaissent pas (ni dans les choix d'une nouvelle mission).
    const sql =
      c.req.valid('query').archived === '1'
        ? `SELECT ${CLIENT_COLUMNS}, archived_at AS archivedAt FROM clients WHERE archived_at IS NOT NULL ORDER BY name`
        : `SELECT ${CLIENT_COLUMNS} FROM clients WHERE archived_at IS NULL ORDER BY name`;
    const { results } = await c.env.DB.prepare(sql).all<Client>();
    return c.json(results, 200);
  },
);

adminRoutes.openapi(
  createRoute({
    method: 'post',
    path: '/clients/{id}/restore',
    tags: ['Admin'],
    summary: 'Restauration d’un client archivé',
    request: { params: IdParam },
    responses: { 200: ok('Restauré'), 404: ok('Introuvable') },
  }),
  async (c) => {
    const { id } = c.req.valid('param');
    const res = await c.env.DB.prepare('UPDATE clients SET archived_at = NULL WHERE id = ? AND archived_at IS NOT NULL').bind(id).run();
    if (!res.meta.changes) throw fail(404, 'Client archivé introuvable');
    return c.json({ ok: true }, 200);
  },
);

adminRoutes.openapi(
  createRoute({
    method: 'post',
    path: '/clients/{id}/archive',
    tags: ['Admin'],
    summary: 'Archivage d’un client (suppression logique)',
    description: 'Le client n’est pas supprimé de la base : il est masqué de la liste. Refusé tant qu’il a des missions actives.',
    request: { params: IdParam },
    responses: { 200: ok('Archivé'), 404: ok('Introuvable'), 409: ok('Missions actives') },
  }),
  async (c) => {
    const { id } = c.req.valid('param');
    const db = c.env.DB;
    const row = await db.prepare('SELECT archived_at FROM clients WHERE id = ?').bind(id).first<{ archived_at: string | null }>();
    if (!row || row.archived_at) throw fail(404, 'Client introuvable');
    const active = await db.prepare('SELECT COUNT(*) AS n FROM missions WHERE client_id = ? AND active = 1').bind(id).first<{ n: number }>();
    if (active?.n) {
      throw fail(409, `Ce client a ${active.n} mission${active.n > 1 ? 's' : ''} active${active.n > 1 ? 's' : ''} : désactivez-les avant de l’archiver`);
    }
    await db.prepare('UPDATE clients SET archived_at = ? WHERE id = ? AND archived_at IS NULL').bind(nowIso(), id).run();
    return c.json({ ok: true }, 200);
  },
);

adminRoutes.openapi(
  createRoute({
    method: 'post',
    path: '/clients',
    tags: ['Admin'],
    summary: 'Création d’un client',
    request: { body: jsonBody(ClientCreateSchema) },
    responses: { 201: ok('Créé') },
  }),
  async (c) => {
    const id = crypto.randomUUID();
    await svc.clientWrite(c.env.DB, svc.toClient(id, c.req.valid('json')), true).run();
    return c.json({ id }, 201);
  },
);

adminRoutes.openapi(
  createRoute({
    method: 'patch',
    path: '/clients/{id}',
    tags: ['Admin'],
    summary: 'Modification d’un client',
    request: { params: IdParam, body: jsonBody(z.object({ name: LabelSchema.optional(), ...ClientFields })) },
    responses: { 200: ok('Modifié'), 404: ok('Introuvable') },
  }),
  async (c) => {
    const { id } = c.req.valid('param');
    const b = c.req.valid('json');
    const current = await getClient(c.env.DB, id);
    const next = { ...current };
    for (const [k, v] of Object.entries(b) as Array<[keyof Client, string | null | undefined]>) if (v !== undefined) (next as Record<string, unknown>)[k] = v;
    await svc.clientWrite(c.env.DB, next, false).run();
    return c.json(next, 200);
  },
);

// ---------------------------------------------------------------- Missions

const { BILLING_FIELDS, BILLING_COLUMNS } = svc;

const MissionCreate = MissionBodySchema.extend({ consultantId: IdSchema, clientId: IdSchema });

const MissionPatch = z.object({
  label: MissionFields.label.optional(),
  startDate: MissionFields.startDate.optional(),
  endDate: MissionFields.endDate,
  tjm: MissionFields.tjm,
  clientValidation: MissionFields.clientValidation,
  validatorName: MissionFields.validatorName,
  validatorEmail: MissionFields.validatorEmail,
  onCall: MissionFields.onCall,
  weekendPolicy: MissionFields.weekendPolicy,
  holidayPolicy: MissionFields.holidayPolicy,
  workedHolidays: MissionFields.workedHolidays,
  holidayRegion: MissionFields.holidayRegion,
  purpose: MissionFields.purpose,
  location: MissionFields.location,
  terms: MissionFields.terms,
  paymentTermsDays: MissionFields.paymentTermsDays,
  purchaseOrder: MissionFields.purchaseOrder,
  onCallDailyRate: MissionFields.onCallDailyRate,
  onCallHourlyRate: MissionFields.onCallHourlyRate,
  onCallNightPct: MissionFields.onCallNightPct,
  onCallWeekendPct: MissionFields.onCallWeekendPct,
  active: z.boolean().optional(),
  color: ColorSchema.optional(),
  addActivities: ActivityLabelsSchema.optional(),
});

adminRoutes.openapi(
  createRoute({ method: 'get', path: '/missions', tags: ['Admin'], summary: 'Missions et leurs activités', responses: { 200: ok('Liste') } }),
  async (c) => c.json(await svc.listMissions(c.env.DB), 200),
);

adminRoutes.openapi(
  createRoute({
    method: 'post',
    path: '/missions',
    tags: ['Admin'],
    summary: 'Création d’une mission avec ses activités',
    request: { body: jsonBody(MissionCreate) },
    responses: { 201: ok('Créée'), 400: ok('Données invalides') },
  }),
  async (c) => {
    const { consultantId, clientId, ...mission } = c.req.valid('json');
    await svc.ensureExists(c.env.DB, 'users', consultantId, 'Consultant');
    await svc.ensureExists(c.env.DB, 'clients', clientId, 'Client');
    const id = crypto.randomUUID();
    await c.env.DB.batch(await svc.missionInsertStmts(c.env.DB, id, consultantId, clientId, mission));
    return c.json({ id }, 201);
  },
);

adminRoutes.openapi(
  createRoute({
    method: 'patch',
    path: '/missions/{id}',
    tags: ['Admin'],
    summary: 'Modification d’une mission (dates, valideur, surcharges de calendrier, activités)',
    request: { params: IdParam, body: jsonBody(MissionPatch) },
    responses: { 200: ok('Mission modifiée'), 404: ok('Introuvable') },
  }),
  async (c) => {
    const { id } = c.req.valid('param');
    const b = c.req.valid('json');
    const m = await svc.getMission(c.env.DB, id);
    const pick = <K extends keyof typeof b>(k: K, fallback: unknown) => (b[k] === undefined ? fallback : b[k]);
    const next = {
      label: pick('label', m.label) as string,
      startDate: pick('startDate', m.startDate) as string,
      endDate: pick('endDate', m.endDate) as string | null,
      tjm: pick('tjm', m.tjm) as number | null,
      clientValidation: pick('clientValidation', m.clientValidation) as boolean,
      validatorName: pick('validatorName', m.validatorName) as string | null,
      validatorEmail: pick('validatorEmail', m.validatorEmail) as string | null,
      onCall: pick('onCall', m.onCall) as boolean,
      weekendPolicy: pick('weekendPolicy', m.weekendPolicy),
      holidayPolicy: pick('holidayPolicy', m.holidayPolicy),
      workedHolidays: pick('workedHolidays', m.workedHolidays),
      holidayRegion: pick('holidayRegion', m.holidayRegion),
      purpose: pick('purpose', m.purpose) as string | null,
      location: pick('location', m.location) as string | null,
      terms: pick('terms', m.terms) as string | null,
      paymentTermsDays: pick('paymentTermsDays', m.paymentTermsDays) as number | null,
      active: b.active ?? m.active,
    };
    svc.checkMission(next);
    const stmts = [
      c.env.DB.prepare(
        `UPDATE missions SET label = ?, start_date = ?, end_date = ?, tjm = ?, client_validation = ?, validator_name = ?, validator_email = ?,
                weekend_policy = ?, holiday_policy = ?, worked_holidays = ?, holiday_region = ?, purpose = ?, location = ?, terms = ?,
                payment_terms_days = ?, on_call = ?, active = ? WHERE id = ?`,
      ).bind(
        next.label,
        next.startDate,
        next.endDate,
        next.tjm,
        next.clientValidation ? 1 : 0,
        next.validatorName,
        next.validatorEmail,
        next.weekendPolicy ?? null,
        next.holidayPolicy ?? null,
        svc.jsonOrNull(next.workedHolidays),
        next.holidayRegion ?? null,
        next.purpose,
        next.location,
        next.terms,
        next.paymentTermsDays,
        next.onCall ? 1 : 0,
        next.active ? 1 : 0,
        id,
      ),
    ];
    stmts.push(
      c.env.DB.prepare(`UPDATE missions SET ${BILLING_COLUMNS.map((col) => `${col} = ?`).join(', ')} WHERE id = ?`).bind(
        ...BILLING_FIELDS.map((f) => (b[f] === undefined ? m[f] : b[f])),
        id,
      ),
    );
    if (b.color) stmts.push(c.env.DB.prepare('UPDATE activities SET color = ? WHERE mission_id = ?').bind(b.color, id));
    const color = b.color ?? m.activities[0]?.color ?? '#3B82F6';
    for (const { label, code } of await svc.codedActivities(c.env.DB, id, b.addActivities ?? [])) stmts.push(svc.newActivityStmt(c.env.DB, id, label, color, code));
    await c.env.DB.batch(stmts);
    return c.json(await svc.getMission(c.env.DB, id), 200);
  },
);

adminRoutes.openapi(
  createRoute({
    method: 'patch',
    path: '/activities/{id}',
    tags: ['Admin'],
    summary: 'Modification / désactivation d’une activité de mission',
    request: { params: IdParam, body: jsonBody(z.object({
            label: z.string().trim().min(1).max(60).optional(),
            code: z.string().trim().toUpperCase().regex(ACTIVITY_CODE_RE, `Code : ${ACTIVITY_CODE_HINT}`).optional(),
            color: ColorSchema.optional(),
            active: z.boolean().optional(),
          })) },
    responses: { 200: ok('Modifiée'), 404: ok('Introuvable') },
  }),
  async (c) => {
    const { id } = c.req.valid('param');
    const b = c.req.valid('json');
    const a = await c.env.DB.prepare('SELECT id, mission_id, label, code, color, active FROM activities WHERE id = ? AND mission_id IS NOT NULL')
      .bind(id)
      .first<{ id: string; mission_id: string; label: string; code: string | null; color: string; active: number }>();
    if (!a) throw fail(404, 'Activité introuvable (les types d’absence ne sont pas modifiables)');
    const code = b.code ?? activityCode(a.code, a.label);
    if (b.code && (await svc.takenCodes(c.env.DB, a.mission_id, id)).includes(b.code)) throw fail(409, `Le code ${b.code} est déjà utilisé par une autre activité de la mission ou une absence`);
    const next = { label: b.label ?? a.label, code, color: b.color ?? a.color, active: b.active ?? !!a.active };
    await c.env.DB.prepare('UPDATE activities SET label = ?, code = ?, color = ?, active = ? WHERE id = ?')
      .bind(next.label, b.code ?? a.code, next.color, next.active ? 1 : 0, id)
      .run();
    return c.json({ id, ...next }, 200);
  },
);
