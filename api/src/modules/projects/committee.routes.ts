import { createRoute } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { AppEnv } from '../../env';
import { today } from '../../core/clock';
import { newRouter, ok, z } from '../../core/router';
import { requireAdmin, requireUser } from '../auth/auth.middleware';
import { loadCompany } from '../settings/settings.repository';
import { renderCommitteePdf } from './committee.pdf';
import { committeeReport } from './committee.service';
import type { ProjectCtx } from './projects.service';

/** Synthèse du portefeuille pour le comité (écran et PDF). Réservé à l'administration. */
export const committeeRoutes = newRouter();
committeeRoutes.use('*', requireUser, requireAdmin);

const ctx = (c: Context<AppEnv>): ProjectCtx => ({ db: c.env.DB, today: today(), userId: c.get('user').id });
const Query = z.object({ days: z.coerce.number().int().min(7).max(180).default(30) });

committeeRoutes.openapi(
  createRoute({ method: 'get', path: '/', tags: ['Projets'], summary: 'Synthèse du portefeuille pour le comité', request: { query: Query }, responses: { 200: ok('Synthèse') } }),
  async (c) => c.json(await committeeReport(ctx(c), c.req.valid('query').days), 200),
);

committeeRoutes.openapi(
  createRoute({
    method: 'get',
    path: '/pdf',
    tags: ['Projets'],
    summary: 'Synthèse du portefeuille en PDF (A4 paysage)',
    request: { query: Query },
    responses: { 200: { description: 'PDF', content: { 'application/pdf': { schema: z.string() } } } },
  }),
  async (c) => {
    const report = await committeeReport(ctx(c), c.req.valid('query').days);
    const company = (await loadCompany(c.env.DB)).legalName || 'Orkidea';
    const pdf = await renderCommitteePdf(report, company);
    return new Response(pdf, {
      headers: {
        'content-type': 'application/pdf',
        'content-disposition': `attachment; filename="synthese-portefeuille-${report.date}.pdf"`,
        'cache-control': 'no-store',
      },
    });
  },
);
