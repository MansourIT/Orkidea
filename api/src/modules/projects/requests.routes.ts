import { createRoute } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { AppEnv } from '../../env';
import { today } from '../../core/clock';
import { DateSchema, IdSchema, jsonBody, newRouter, ok, z } from '../../core/router';
import { requireAdmin, requireUser } from '../auth/auth.middleware';
import type { ProjectCtx } from './projects.service';
import * as svc from './requests.service';

/** Demandes de projets à arbitrer. Réservé à l'administration. */
export const requestRoutes = newRouter();
requestRoutes.use('*', requireUser, requireAdmin);

const ctx = (c: Context<AppEnv>): ProjectCtx => ({ db: c.env.DB, today: today(), userId: c.get('user').id });
const IdParam = z.object({ id: IdSchema });
const Scale = z.number().int().min(1).max(5);
const Fields = z.object({
  title: z.string().trim().min(1, 'Intitulé obligatoire').max(120),
  clientId: IdSchema.nullable(),
  requester: z.string().trim().max(120).nullable(),
  description: z.string().trim().max(2000).nullable(),
  kind: z.enum(['BUILD', 'RUN']),
  estimatedBudget: z.number().int().min(0).max(100_000_000_00),
  wishedStart: DateSchema.nullable(),
  value: Scale,
  urgency: Scale,
  risk: Scale,
});
const Note = z.string().trim().max(1000).nullable().optional();

requestRoutes.openapi(
  createRoute({ method: 'get', path: '/', tags: ['Projets'], summary: 'Demandes de projets, par priorité', responses: { 200: ok('Liste') } }),
  async (c) => c.json(await svc.listRequests(ctx(c)), 200),
);

requestRoutes.openapi(
  createRoute({ method: 'get', path: '/history', tags: ['Projets'], summary: 'Historique des arbitrages (le plus récent d’abord)', request: { query: z.object({ since: DateSchema.optional(), limit: z.coerce.number().int().min(1).max(500).default(100) }) }, responses: { 200: ok('Historique') } }),
  async (c) => c.json(await svc.history(ctx(c), c.req.valid('query')), 200),
);

requestRoutes.openapi(
  createRoute({ method: 'post', path: '/', tags: ['Projets'], summary: 'Nouvelle demande de projet', request: { body: jsonBody(Fields.partial({ clientId: true, requester: true, description: true, kind: true, estimatedBudget: true, wishedStart: true, value: true, urgency: true, risk: true })) }, responses: { 201: ok('Créée') } }),
  async (c) => {
    const b = c.req.valid('json');
    const r = await svc.createRequest(ctx(c), {
      title: b.title, clientId: b.clientId ?? null, requester: b.requester ?? null, description: b.description ?? null, kind: b.kind ?? 'BUILD',
      estimatedBudget: b.estimatedBudget ?? 0, wishedStart: b.wishedStart ?? null, value: b.value ?? 3, urgency: b.urgency ?? 3, risk: b.risk ?? 3,
    });
    return c.json(r, 201);
  },
);

requestRoutes.openapi(
  createRoute({ method: 'patch', path: '/{id}', tags: ['Projets'], summary: 'Modification d’une demande ouverte', request: { params: IdParam, body: jsonBody(Fields.partial()) }, responses: { 200: ok('Modifiée'), 409: ok('Déjà arbitrée') } }),
  async (c) => c.json(await svc.updateRequest(ctx(c), c.req.valid('param').id, c.req.valid('json')), 200),
);

requestRoutes.openapi(
  createRoute({ method: 'post', path: '/{id}/decision', tags: ['Projets'], summary: 'À l’étude, refus (motif obligatoire) ou réouverture', request: { params: IdParam, body: jsonBody(z.object({ status: z.enum(['NOUVELLE', 'A_L_ETUDE', 'REFUSEE']), note: Note })) }, responses: { 200: ok('Décidée') } }),
  async (c) => {
    const b = c.req.valid('json');
    return c.json(await svc.decideRequest(ctx(c), c.req.valid('param').id, b.status, b.note ?? null), 200);
  },
);

requestRoutes.openapi(
  createRoute({ method: 'post', path: '/{id}/accept', tags: ['Projets'], summary: 'Acceptation : crée le projet en cadrage', request: { params: IdParam, body: jsonBody(z.object({ startDate: DateSchema, endDate: DateSchema, note: Note })) }, responses: { 201: ok('Projet créé') } }),
  async (c) => {
    const b = c.req.valid('json');
    return c.json(await svc.acceptRequest(ctx(c), c.req.valid('param').id, b, b.note ?? null), 201);
  },
);

requestRoutes.openapi(
  createRoute({ method: 'delete', path: '/{id}', tags: ['Projets'], summary: 'Suppression d’une demande non acceptée', request: { params: IdParam }, responses: { 200: ok('Supprimée') } }),
  async (c) => {
    await svc.deleteRequest(ctx(c), c.req.valid('param').id);
    return c.json({ ok: true }, 200);
  },
);
