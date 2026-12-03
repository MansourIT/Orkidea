import { createRoute } from '@hono/zod-openapi';
import { today } from '../../core/clock';
import { jsonBody, newRouter, ok, z } from '../../core/router';
import { requireAdmin, requireUser } from '../auth/auth.middleware';
import { ReminderSettingsSchema } from './reminders.schemas';
import * as svc from './reminders.service';

/** Relances automatiques : réglages, aperçu, envoi immédiat, journal. Réservé à l'administration. */
export const reminderRoutes = newRouter();
reminderRoutes.use('*', requireUser, requireAdmin);

reminderRoutes.openapi(
  createRoute({ method: 'get', path: '/settings', tags: ['Relances'], summary: 'Réglages des relances', responses: { 200: ok('Réglages') } }),
  async (c) => c.json(await svc.loadReminderSettings(c.env.DB), 200),
);

reminderRoutes.openapi(
  createRoute({ method: 'put', path: '/settings', tags: ['Relances'], summary: 'Modification des réglages', request: { body: jsonBody(ReminderSettingsSchema) }, responses: { 200: ok('Enregistrés') } }),
  async (c) => {
    const s = c.req.valid('json');
    await svc.saveReminderSettings(c.env.DB, s, c.get('user').id);
    return c.json(s, 200);
  },
);

reminderRoutes.openapi(
  createRoute({ method: 'get', path: '/preview', tags: ['Relances'], summary: 'Relances qui partiraient aujourd’hui (aucun envoi)', responses: { 200: ok('Aperçu') } }),
  async (c) => c.json(await svc.previewReminders(c.env, today()), 200),
);

reminderRoutes.openapi(
  createRoute({ method: 'post', path: '/run', tags: ['Relances'], summary: 'Envoi immédiat des relances dues (sans doublon)', responses: { 200: ok('Résultat') } }),
  async (c) => c.json(await svc.runReminders(c.env, today()), 200),
);

reminderRoutes.openapi(
  createRoute({ method: 'get', path: '/history', tags: ['Relances'], summary: 'Journal des relances envoyées', request: { query: z.object({ limit: z.coerce.number().int().min(1).max(500).default(100) }) }, responses: { 200: ok('Journal') } }),
  async (c) => c.json(await svc.reminderHistory(c.env.DB, c.req.valid('query').limit), 200),
);
