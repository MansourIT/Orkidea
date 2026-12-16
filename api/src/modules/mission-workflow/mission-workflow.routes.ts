import { createRoute } from '@hono/zod-openapi';
import { EmailSchema, IdSchema, jsonBody, newRouter, ok, z } from '../../core/router';
import { ClientCreateSchema, LabelSchema, MissionBodySchema, QualificationSchema } from '../admin/admin.schemas';
import { requireAdmin, requireUser } from '../auth/auth.middleware';
import { sendInBackground } from '../../core/mail';
import { inviteNow, inviteOnSignature } from './access.service';
import * as svc from './mission-workflow.service';
import { getDossier, todoList } from './suivi.service';

/** Assistant « Nouvelle mission » (rôle admin). */
export const missionWorkflowRoutes = newRouter();
missionWorkflowRoutes.use('*', requireUser, requireAdmin);

const IdParam = z.object({ id: IdSchema });

const DossierSchema = z.object({
  client: z.union([z.object({ id: IdSchema }), z.object({ create: ClientCreateSchema })]),
  consultant: z.union([z.object({ id: IdSchema }), z.object({ create: z.object({ email: EmailSchema, name: LabelSchema, qualification: QualificationSchema }) })]),
  mission: MissionBodySchema,
  draftId: IdSchema.optional(),
});

missionWorkflowRoutes.openapi(
  createRoute({
    method: 'post',
    path: '/dossiers',
    tags: ['Assistant mission'],
    summary: 'Création d’une mission avec, si besoin, son client et son consultant (une seule transaction)',
    request: { body: jsonBody(DossierSchema) },
    responses: { 201: ok('Créée'), 400: ok('Données invalides'), 409: ok('Email du consultant déjà utilisé') },
  }),
  async (c) => c.json(await svc.createDossier(c.env.DB, c.get('user'), c.req.valid('json')), 201),
);

// ---------------------------------------------------------------- Suivi

missionWorkflowRoutes.openapi(
  createRoute({ method: 'get', path: '/todo', tags: ['Suivi des missions'], summary: 'Liste « À faire » (contrats, accès, factures, brouillons)', responses: { 200: ok('Actions') } }),
  async (c) => c.json(await todoList(c.env.DB, c.get('user')), 200),
);

missionWorkflowRoutes.openapi(
  createRoute({ method: 'get', path: '/missions/{id}', tags: ['Suivi des missions'], summary: 'Dossier de mission (étapes calculées, contrat, accès, CRA, factures)', request: { params: IdParam }, responses: { 200: ok('Dossier'), 404: ok('Introuvable') } }),
  async (c) => c.json(await getDossier(c.env.DB, c.req.valid('param').id), 200),
);

missionWorkflowRoutes.openapi(
  createRoute({
    method: 'post',
    path: '/missions/{id}/invite',
    tags: ['Suivi des missions'],
    summary: 'Invitation du consultant : maintenant, ou au dépôt du contrat signé',
    request: { params: IdParam, body: jsonBody(z.object({ when: z.enum(['maintenant', 'signature']) })) },
    responses: { 200: ok('Dossier à jour'), 404: ok('Introuvable'), 409: ok('Compte désactivé') },
  }),
  async (c) => {
    const { id } = c.req.valid('param');
    const user = c.get('user');
    const mail =
      c.req.valid('json').when === 'maintenant' ? await inviteNow(c.env.DB, c.env.APP_URL, user, id) : await inviteOnSignature(c.env.DB, c.env.APP_URL, user, id);
    if (mail) sendInBackground(c, mail, 'invitation consultant');
    return c.json(await getDossier(c.env.DB, id), 200);
  },
);

// ---------------------------------------------------------------- Brouillons

missionWorkflowRoutes.openapi(
  createRoute({ method: 'get', path: '/drafts', tags: ['Assistant mission'], summary: 'Mes brouillons', responses: { 200: ok('Liste') } }),
  async (c) => c.json(await svc.listDrafts(c.env.DB, c.get('user')), 200),
);

missionWorkflowRoutes.openapi(
  createRoute({ method: 'get', path: '/drafts/{id}', tags: ['Assistant mission'], summary: 'Brouillon', request: { params: IdParam }, responses: { 200: ok('Brouillon'), 404: ok('Introuvable') } }),
  async (c) => c.json(await svc.getDraft(c.env.DB, c.get('user'), c.req.valid('param').id), 200),
);

missionWorkflowRoutes.openapi(
  createRoute({
    method: 'put',
    path: '/drafts/{id}',
    tags: ['Assistant mission'],
    summary: 'Enregistrement d’un brouillon (création ou mise à jour)',
    request: { params: IdParam, body: jsonBody(z.object({ title: z.string().trim().min(1).max(160), step: z.number().int().min(0).max(20), data: z.unknown() })) },
    responses: { 200: ok('Enregistré'), 400: ok('Trop volumineux'), 404: ok('Brouillon d’un autre administrateur') },
  }),
  async (c) => c.json(await svc.saveDraft(c.env.DB, c.get('user'), c.req.valid('param').id, c.req.valid('json')), 200),
);

missionWorkflowRoutes.openapi(
  createRoute({ method: 'delete', path: '/drafts/{id}', tags: ['Assistant mission'], summary: 'Abandon d’un brouillon', request: { params: IdParam }, responses: { 200: ok('Supprimé'), 404: ok('Introuvable') } }),
  async (c) => {
    await svc.deleteDraft(c.env.DB, c.get('user'), c.req.valid('param').id);
    return c.json({ ok: true }, 200);
  },
);
