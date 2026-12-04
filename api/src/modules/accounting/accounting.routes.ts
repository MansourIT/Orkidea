import { createRoute } from '@hono/zod-openapi';
import { DateSchema, jsonBody, newRouter, ok, z } from '../../core/router';
import { requireAdmin, requireUser } from '../auth/auth.middleware';
import { AccountingSettingsSchema } from './accounting.schemas';
import * as svc from './accounting.service';

const Period = z.object({ from: DateSchema, to: DateSchema });

/** Export comptable (écritures au format FEC) et plan comptable. Réservé à l'administration. */
export const accountingRoutes = newRouter();
accountingRoutes.use('*', requireUser, requireAdmin);

accountingRoutes.openapi(
  createRoute({ method: 'get', path: '/settings', tags: ['Comptabilité'], summary: 'Plan comptable et journaux', responses: { 200: ok('Réglages') } }),
  async (c) => c.json(await svc.loadAccountingSettings(c.env.DB), 200),
);

accountingRoutes.openapi(
  createRoute({ method: 'put', path: '/settings', tags: ['Comptabilité'], summary: 'Modification du plan comptable', request: { body: jsonBody(AccountingSettingsSchema) }, responses: { 200: ok('Enregistrés') } }),
  async (c) => {
    const s = c.req.valid('json');
    await svc.saveAccountingSettings(c.env.DB, s, c.get('user').id);
    return c.json(s, 200);
  },
);

accountingRoutes.openapi(
  createRoute({ method: 'get', path: '/preview', tags: ['Comptabilité'], summary: 'Synthèse des écritures de la période et points à vérifier', request: { query: Period }, responses: { 200: ok('Synthèse') } }),
  async (c) => {
    const { from, to } = c.req.valid('query');
    return c.json(await svc.accountingPreview(c.env.DB, from, to), 200);
  },
);

accountingRoutes.openapi(
  createRoute({
    method: 'get',
    path: '/export',
    tags: ['Comptabilité'],
    summary: 'Fichier des écritures au format FEC (tabulations, UTF-8)',
    request: { query: Period },
    responses: { 200: { description: 'Fichier texte', content: { 'application/octet-stream': { schema: z.string() } } } },
  }),
  async (c) => {
    const { from, to } = c.req.valid('query');
    const f = await svc.accountingFile(c.env.DB, from, to);
    return new Response(f.body, {
      headers: { 'content-type': 'text/plain; charset=utf-8', 'content-disposition': `attachment; filename="${f.name}"`, 'cache-control': 'private, no-store' },
    });
  },
);
