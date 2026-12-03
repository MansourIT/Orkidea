import { createRoute } from '@hono/zod-openapi';
import { DateSchema, IdSchema, jsonBody, MonthSchema, newRouter, ok, z } from '../../core/router';
import { requireAdmin, requireUser } from '../auth/auth.middleware';
import { assertMonthInRange } from '../timesheets/timesheets.service';
import { today } from '../../core/clock';
import * as svc from './expenses.service';

const Fields = z.object({
  date: DateSchema,
  category: z.enum(['TRANSPORT', 'KILOMETRES', 'REPAS', 'HEBERGEMENT', 'AUTRE']),
  description: z.string().trim().min(1, 'Description obligatoire').max(200),
  amountTtc: z.number().int().min(1).max(100_000_00),
  vat: z.number().int().min(0).max(100_000_00),
  missionId: IdSchema.nullable(),
  rebillable: z.boolean(),
});
const MonthParam = z.object({ month: MonthSchema });
const ItemParam = z.object({ month: MonthSchema, id: IdSchema });
const fileResponse = { 200: { description: 'Justificatif', content: { 'application/octet-stream': { schema: z.string() } } } };

const download = (r: { body: ReadableStream; type: string; name: string }) =>
  new Response(r.body, {
    headers: {
      'content-type': r.type,
      // Affichage dans le navigateur (photo, PDF) ; nom encodé pour les accents.
      'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(r.name)}`,
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
    },
  });

/** Notes de frais du consultant connecté, par mois de CRA. */
export const expenseRoutes = newRouter();
expenseRoutes.use('*', requireUser);

expenseRoutes.openapi(
  createRoute({ method: 'get', path: '/{month}', tags: ['Notes de frais'], summary: 'Notes de frais du mois', request: { params: MonthParam }, responses: { 200: ok('Liste') } }),
  async (c) => c.json(await svc.listExpenses(c.env.DB, c.get('user').id, c.req.valid('param').month), 200),
);

expenseRoutes.openapi(
  createRoute({ method: 'post', path: '/{month}', tags: ['Notes de frais'], summary: 'Nouvelle note de frais', request: { params: MonthParam, body: jsonBody(Fields) }, responses: { 201: ok('Créée'), 409: ok('CRA soumis') } }),
  async (c) => {
    const { month } = c.req.valid('param');
    assertMonthInRange(month, today());
    return c.json(await svc.createExpense(c.env.DB, c.get('user').id, month, c.req.valid('json')), 201);
  },
);

expenseRoutes.openapi(
  createRoute({ method: 'put', path: '/{month}/{id}', tags: ['Notes de frais'], summary: 'Modification d’une note de frais', request: { params: ItemParam, body: jsonBody(Fields) }, responses: { 200: ok('Modifiée') } }),
  async (c) => {
    const p = c.req.valid('param');
    return c.json(await svc.updateExpense(c.env.DB, c.get('user').id, p.month, p.id, c.req.valid('json')), 200);
  },
);

expenseRoutes.openapi(
  createRoute({ method: 'delete', path: '/{month}/{id}', tags: ['Notes de frais'], summary: 'Suppression (justificatif compris)', request: { params: ItemParam }, responses: { 200: ok('Supprimée') } }),
  async (c) => {
    const p = c.req.valid('param');
    await svc.deleteExpense(c.env.DB, c.env.CONTRACTS, c.get('user').id, p.month, p.id);
    return c.json({ ok: true }, 200);
  },
);

/** Dépôt du justificatif : corps brut (image ou PDF), nom du fichier en paramètre (?name=). */
expenseRoutes.openapi(
  createRoute({
    method: 'put',
    path: '/{month}/{id}/receipt',
    tags: ['Notes de frais'],
    summary: 'Dépôt du justificatif (photo ou PDF, 5 Mo au plus)',
    request: { params: ItemParam, query: z.object({ name: z.string().max(200).default('justificatif') }) },
    responses: { 200: ok('Déposé'), 413: ok('Trop lourd'), 415: ok('Type refusé') },
  }),
  async (c) => {
    const p = c.req.valid('param');
    const data = new Uint8Array(await c.req.arrayBuffer());
    const expense = await svc.uploadReceipt(c.env.DB, c.env.CONTRACTS, c.get('user').id, p.month, p.id, { data, type: c.req.header('content-type') ?? '', name: c.req.valid('query').name });
    return c.json(expense, 200);
  },
);

expenseRoutes.openapi(
  createRoute({ method: 'get', path: '/{month}/{id}/receipt', tags: ['Notes de frais'], summary: 'Justificatif', request: { params: ItemParam }, responses: { ...fileResponse, 404: ok('Aucun justificatif') } }),
  async (c) => {
    const p = c.req.valid('param');
    return download(await svc.ownReceipt(c.env.DB, c.env.CONTRACTS, c.get('user').id, p.month, p.id));
  },
);

/** Consultation par l'administration, par CRA. */
export const adminExpenseRoutes = newRouter();
adminExpenseRoutes.use('*', requireUser, requireAdmin);

adminExpenseRoutes.openapi(
  createRoute({ method: 'get', path: '/{timesheetId}', tags: ['Notes de frais'], summary: 'Notes de frais d’un CRA', request: { params: z.object({ timesheetId: IdSchema }) }, responses: { 200: ok('Liste') } }),
  async (c) => c.json(await svc.adminExpenses(c.env.DB, c.req.valid('param').timesheetId), 200),
);

adminExpenseRoutes.openapi(
  createRoute({ method: 'get', path: '/{timesheetId}/{id}/receipt', tags: ['Notes de frais'], summary: 'Justificatif', request: { params: z.object({ timesheetId: IdSchema, id: IdSchema }) }, responses: { ...fileResponse, 404: ok('Aucun justificatif') } }),
  async (c) => {
    const p = c.req.valid('param');
    return download(await svc.adminReceipt(c.env.DB, c.env.CONTRACTS, p.timesheetId, p.id));
  },
);
