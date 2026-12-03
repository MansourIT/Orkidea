import { createRoute } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { AppEnv } from '../../env';
import { today } from '../../core/clock';
import { DateSchema, IdSchema, jsonBody, MonthSchema, newRouter, ok, z } from '../../core/router';
import { loadSettings } from '../settings/settings.repository';
import { requireAdmin, requireUser } from '../auth/auth.middleware';
import * as svc from './projects.service';

/** Gestion de projets : portefeuille, budget, missions rattachées. Réservé à l'administration. */
export const projectRoutes = newRouter();
projectRoutes.use('*', requireUser, requireAdmin);

const ctx = (c: Context<AppEnv>): svc.ProjectCtx => ({ db: c.env.DB, today: today(), userId: c.get('user').id });

const IdParam = z.object({ id: IdSchema });
const Cents = z.number().int().min(0).max(100_000_000_00);
const NullableId = IdSchema.nullable();

const ProjectFields = z.object({
  name: z.string().trim().min(1, 'Nom obligatoire').max(120),
  clientId: NullableId,
  leadId: NullableId,
  kind: z.enum(['BUILD', 'RUN']),
  status: z.enum(['CADRAGE', 'EN_COURS', 'SUSPENDU', 'CLOS']),
  weather: z.enum(['SOLEIL', 'NUAGES', 'ORAGE']),
  progress: z.number().int().min(0).max(100),
  startDate: DateSchema,
  endDate: DateSchema,
  description: z.string().trim().max(2000).nullable(),
  value: z.number().int().min(1).max(5).nullable(),
  risk: z.number().int().min(1).max(5).nullable(),
});
const CreateProject = ProjectFields.partial({ clientId: true, leadId: true, kind: true, status: true, weather: true, progress: true, description: true, value: true, risk: true }).refine(
  (p) => p.endDate >= p.startDate,
  { message: 'La fin doit être postérieure au début', path: ['endDate'] },
);
const LineFields = z.object({
  category: z.enum(['INTERNE', 'SOUS_TRAITANCE', 'LICENCES', 'MATERIEL', 'FRAIS', 'AUTRE']),
  label: z.string().trim().min(1, 'Libellé obligatoire').max(120),
  budget: Cents,
  committed: Cents,
  remaining: Cents.nullable(),
});

projectRoutes.openapi(
  createRoute({ method: 'get', path: '/', tags: ['Projets'], summary: 'Portefeuille de projets avec budget et alertes', responses: { 200: ok('Liste') } }),
  async (c) => c.json(await svc.listProjects(ctx(c)), 200),
);

projectRoutes.openapi(
  createRoute({ method: 'get', path: '/roadmap', tags: ['Projets'], summary: 'Feuille de route : projets, jalons, dépendances', responses: { 200: ok('Feuille de route') } }),
  async (c) => c.json(await svc.roadmap(ctx(c)), 200),
);

projectRoutes.openapi(
  createRoute({
    method: 'get',
    path: '/capacity',
    tags: ['Projets'],
    summary: 'Plan de charge : consultants × mois (prévu, réel des CRA, absences)',
    request: { query: z.object({ from: MonthSchema, months: z.coerce.number().int().min(1).max(24).default(6) }) },
    responses: { 200: ok('Plan de charge') },
  }),
  async (c) => {
    const q = c.req.valid('query');
    const region = (await loadSettings(c.env.DB)).calendar.holidayRegion;
    return c.json(await svc.capacity(ctx(c), region, q.from, q.months), 200);
  },
);

projectRoutes.openapi(
  createRoute({
    method: 'put',
    path: '/capacity',
    tags: ['Projets'],
    summary: 'Jours prévus d’un consultant sur un projet pour un mois (0 supprime)',
    request: { body: jsonBody(z.object({ projectId: IdSchema, userId: IdSchema, month: MonthSchema, days: z.number().min(0).max(31) })) },
    responses: { 200: ok('Enregistré') },
  }),
  async (c) => {
    await svc.setCapacity(ctx(c), c.req.valid('json'));
    return c.json({ ok: true }, 200);
  },
);

projectRoutes.openapi(
  createRoute({ method: 'post', path: '/', tags: ['Projets'], summary: 'Création d’un projet', request: { body: jsonBody(CreateProject) }, responses: { 201: ok('Créé') } }),
  async (c) => {
    const b = c.req.valid('json');
    const id = await svc.createProject(ctx(c), {
      name: b.name, clientId: b.clientId ?? null, leadId: b.leadId ?? null, kind: b.kind ?? 'BUILD', status: b.status ?? 'CADRAGE',
      weather: b.weather ?? 'SOLEIL', progress: b.progress ?? 0, startDate: b.startDate, endDate: b.endDate, description: b.description ?? null,
      value: b.value ?? null, risk: b.risk ?? null,
    });
    return c.json({ id }, 201);
  },
);

projectRoutes.openapi(
  createRoute({ method: 'get', path: '/{id}', tags: ['Projets'], summary: 'Projet : budget, réel, courbe, missions', request: { params: IdParam }, responses: { 200: ok('Projet'), 404: ok('Introuvable') } }),
  async (c) => c.json(await svc.getProject(ctx(c), c.req.valid('param').id), 200),
);

projectRoutes.openapi(
  createRoute({ method: 'patch', path: '/{id}', tags: ['Projets'], summary: 'Modification d’un projet', request: { params: IdParam, body: jsonBody(ProjectFields.partial()) }, responses: { 200: ok('Modifié') } }),
  async (c) => c.json(await svc.updateProject(ctx(c), c.req.valid('param').id, c.req.valid('json')), 200),
);

projectRoutes.openapi(
  createRoute({ method: 'delete', path: '/{id}', tags: ['Projets'], summary: 'Suppression d’un projet (budget et dépenses compris)', request: { params: IdParam }, responses: { 200: ok('Supprimé') } }),
  async (c) => {
    await svc.deleteProject(ctx(c), c.req.valid('param').id);
    return c.json({ ok: true }, 200);
  },
);

projectRoutes.openapi(
  createRoute({ method: 'put', path: '/{id}/missions', tags: ['Projets'], summary: 'Missions rattachées (leurs CRA validés alimentent le réel)', request: { params: IdParam, body: jsonBody(z.object({ missionIds: z.array(IdSchema).max(50) })) }, responses: { 200: ok('Rattachées'), 409: ok('Mission d’un autre projet') } }),
  async (c) => c.json(await svc.setMissions(ctx(c), c.req.valid('param').id, c.req.valid('json').missionIds), 200),
);

projectRoutes.openapi(
  createRoute({ method: 'post', path: '/{id}/lines', tags: ['Projets'], summary: 'Ajout d’une ligne budgétaire', request: { params: IdParam, body: jsonBody(LineFields) }, responses: { 200: ok('Ajoutée') } }),
  async (c) => c.json(await svc.addLine(ctx(c), c.req.valid('param').id, c.req.valid('json')), 200),
);

const LineParam = z.object({ id: IdSchema, lineId: IdSchema });
projectRoutes.openapi(
  createRoute({ method: 'patch', path: '/{id}/lines/{lineId}', tags: ['Projets'], summary: 'Modification d’une ligne budgétaire', request: { params: LineParam, body: jsonBody(LineFields.partial()) }, responses: { 200: ok('Modifiée') } }),
  async (c) => {
    const p = c.req.valid('param');
    return c.json(await svc.updateLine(ctx(c), p.id, p.lineId, c.req.valid('json')), 200);
  },
);

projectRoutes.openapi(
  createRoute({ method: 'delete', path: '/{id}/lines/{lineId}', tags: ['Projets'], summary: 'Suppression d’une ligne budgétaire sans dépense', request: { params: LineParam }, responses: { 200: ok('Supprimée'), 409: ok('Ligne avec dépenses') } }),
  async (c) => {
    const p = c.req.valid('param');
    return c.json(await svc.deleteLine(ctx(c), p.id, p.lineId), 200);
  },
);

projectRoutes.openapi(
  createRoute({
    method: 'post',
    path: '/{id}/costs',
    tags: ['Projets'],
    summary: 'Ajout d’une dépense réelle (facture fournisseur, licence, frais)',
    request: {
      params: IdParam,
      body: jsonBody(z.object({ lineId: IdSchema, date: DateSchema, label: z.string().trim().min(1, 'Libellé obligatoire').max(160), reference: z.string().trim().max(80).nullable(), amount: Cents.min(1, 'Montant obligatoire') })),
    },
    responses: { 200: ok('Ajoutée') },
  }),
  async (c) => c.json(await svc.addCost(ctx(c), c.req.valid('param').id, c.req.valid('json')), 200),
);

projectRoutes.openapi(
  createRoute({ method: 'delete', path: '/{id}/costs/{costId}', tags: ['Projets'], summary: 'Suppression d’une dépense', request: { params: z.object({ id: IdSchema, costId: IdSchema }) }, responses: { 200: ok('Supprimée') } }),
  async (c) => {
    const p = c.req.valid('param');
    return c.json(await svc.deleteCost(ctx(c), p.id, p.costId), 200);
  },
);

const MilestoneFields = z.object({ label: z.string().trim().min(1, 'Libellé obligatoire').max(120), date: DateSchema });
const MilestoneParam = z.object({ id: IdSchema, milestoneId: IdSchema });

projectRoutes.openapi(
  createRoute({ method: 'post', path: '/{id}/milestones', tags: ['Projets'], summary: 'Ajout d’un jalon', request: { params: IdParam, body: jsonBody(MilestoneFields) }, responses: { 200: ok('Ajouté') } }),
  async (c) => c.json(await svc.addMilestone(ctx(c), c.req.valid('param').id, c.req.valid('json')), 200),
);

projectRoutes.openapi(
  createRoute({ method: 'patch', path: '/{id}/milestones/{milestoneId}', tags: ['Projets'], summary: 'Modification d’un jalon (atteint ou non)', request: { params: MilestoneParam, body: jsonBody(MilestoneFields.extend({ done: z.boolean() }).partial()) }, responses: { 200: ok('Modifié') } }),
  async (c) => {
    const p = c.req.valid('param');
    return c.json(await svc.updateMilestone(ctx(c), p.id, p.milestoneId, c.req.valid('json')), 200);
  },
);

projectRoutes.openapi(
  createRoute({ method: 'delete', path: '/{id}/milestones/{milestoneId}', tags: ['Projets'], summary: 'Suppression d’un jalon', request: { params: MilestoneParam }, responses: { 200: ok('Supprimé') } }),
  async (c) => {
    const p = c.req.valid('param');
    return c.json(await svc.deleteMilestone(ctx(c), p.id, p.milestoneId), 200);
  },
);

projectRoutes.openapi(
  createRoute({ method: 'put', path: '/{id}/dependencies', tags: ['Projets'], summary: 'Prédécesseurs du projet (sans cycle)', request: { params: IdParam, body: jsonBody(z.object({ dependsOn: z.array(IdSchema).max(20) })) }, responses: { 200: ok('Enregistrés'), 409: ok('Dépendance circulaire') } }),
  async (c) => c.json(await svc.setDependencies(ctx(c), c.req.valid('param').id, c.req.valid('json').dependsOn), 200),
);
