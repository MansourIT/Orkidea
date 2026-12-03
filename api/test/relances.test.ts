import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { DEFAULT_REMINDER_SETTINGS, addWorkingDays, type ReminderPreview, type ReminderSettings, type SentReminder } from '../../shared/relances';
import type { AdminTimesheetBoard, Timesheet } from '../../shared/types';
import { todayInParis } from '../../shared/dates';
import { today } from '../src/core/clock';
import { previewReminders, runReminders, saveReminderSettings } from '../src/modules/reminders/reminders.service';
import { ADMIN, CONSULTANT, MONTH, call, captureMails, json, login } from './helpers';

const BASE = '/api/admin/reminders';
const ON: ReminderSettings = { ...DEFAULT_REMINDER_SETTINGS, enabled: true };

/** Lance les relances d'un jour donné et renvoie les emails « affichés » (MAIL_DEV_LOG). */
async function run(day: string) {
  const mails = captureMails();
  const result = await runReminders(env, day);
  return { result, mails: [...mails] };
}

describe('relances automatiques', () => {
  it('réglages : désactivées par défaut, réservés aux admins, validés', async () => {
    const admin = await login(ADMIN);
    expect((await json<ReminderSettings>(await call(`${BASE}/settings`, { cookie: admin }))).enabled).toBe(false);
    expect((await call(`${BASE}/settings`, { cookie: await login(CONSULTANT) })).status).toBe(403);
    expect((await call(`${BASE}/settings`, { method: 'PUT', cookie: admin, body: { ...ON, consultants: { ...ON.consultants, max: 0 } } })).status).toBe(400);
    expect((await call(`${BASE}/settings`, { method: 'PUT', cookie: admin, body: ON })).status).toBe(200);
    expect((await json<ReminderSettings>(await call(`${BASE}/settings`, { cookie: admin }))).enabled).toBe(true);
  });

  it('désactivées ou jour non ouvré : rien ne part', async () => {
    expect((await run('2026-12-03')).result.skipped).toBe('Relances désactivées');
    await saveReminderSettings(env.DB, ON, 'u-admin');
    expect((await run('2026-12-05')).result.skipped).toBe('Jour non ouvré');
  });

  it('CRA en retard : à l’échéance, puis tous les 2 jours ouvrés, 3 fois au plus, sans doublon ; copie admin au dernier', async () => {
    await saveReminderSettings(env.DB, ON, 'u-admin');
    // Novembre 2026 : date limite = 3e jour ouvré de décembre (jeudi 3). Jean Dupont n'a pas soumis.
    const preview = await previewReminders(env, '2026-12-02');
    expect(preview.planned.filter((p) => p.kind === 'CRA_EN_RETARD')).toEqual([]);

    let r = await run('2026-12-03');
    expect(r.result.sent.map((s) => [s.kind, s.rank, s.to])).toEqual([['CRA_EN_RETARD', 1, 'jean.dupont@example.com']]);
    expect(r.mails.map((m) => m.subject)).toEqual(['Rappel : CRA de novembre 2026 à soumettre']);
    expect(r.mails[0].links[0]).toBe(`${env.APP_URL}/saisie/2026-11`);

    expect((await run('2026-12-03')).result.sent).toEqual([]); // rejoué le même jour
    expect((await run('2026-12-04')).result.sent).toEqual([]); // 1 jour ouvré seulement
    r = await run('2026-12-07');
    expect(r.result.sent.map((s) => s.rank)).toEqual([2]);
    r = await run('2026-12-09');
    expect(r.result.sent.map((s) => s.rank)).toEqual([3]);
    expect(r.mails.map((m) => [m.to, m.subject])).toEqual([
      ['jean.dupont@example.com', 'Dernier rappel : CRA de novembre 2026 à soumettre'],
      ['contact@orkidea.fr', 'Relances automatiques : points à suivre'],
    ]);
    expect((await run('2026-12-11')).result.sent).toEqual([]); // maximum atteint

    const admin = await login(ADMIN);
    const history = await json<SentReminder[]>(await call(`${BASE}/history`, { cookie: admin }));
    expect(history.map((h) => [h.kind, h.rank, h.max])).toEqual([['CRA_EN_RETARD', 3, 3], ['CRA_EN_RETARD', 2, 3], ['CRA_EN_RETARD', 1, 3]]);

    // Écran « CRA du mois » : dernière relance du consultant.
    const board = await json<AdminTimesheetBoard>(await call('/api/admin/timesheets?month=2026-11', { cookie: admin }));
    expect(board.rows.find((r) => r.consultantId === 'u-jd')?.lastReminder).toEqual({ rank: 3, max: 3, day: '2026-12-09', toValidator: false });
  });

  it('rappel de fin de mois : la veille du dernier jour ouvré, une seule fois', async () => {
    await saveReminderSettings(env.DB, { ...ON, consultants: { ...ON.consultants, overdue: false } }, 'u-admin');
    expect((await run('2026-11-26')).result.sent).toEqual([]);
    const r = await run('2026-11-27'); // dernier jour ouvré : lundi 30
    expect(r.result.sent.map((s) => [s.kind, s.label])).toEqual([['FIN_DE_MOIS', 'Jean Dupont · novembre 2026']]);
    expect((await run('2026-11-30')).result.sent).toEqual([]);
  });

  it('valideur client : nouveaux liens 2 jours ouvrés après la soumission, tracés comme relance système', async () => {
    await saveReminderSettings(env.DB, ON, 'u-admin');
    const cookie = await login(CONSULTANT);
    await call(`/api/timesheets/${MONTH}`, { method: 'PUT', cookie, body: { entries: [{ date: '2026-11-02', activityId: 'a-alpha-dev', quantity: 1 }] } });
    const ts = await json<Timesheet>(await call(`/api/timesheets/${MONTH}/submit`, { method: 'POST', cookie }));
    expect(ts.status).toBe('SOUMIS');
    // Base : date d'envoi de la demande de validation (horloge réelle de la base, à l'heure de Paris).
    const since = (await env.DB.prepare('SELECT created_at AS c FROM validations LIMIT 1').first<{ c: string }>())!.c;
    const sentDay = todayInParis(new Date(`${since.replace(' ', 'T')}Z`));
    const start = addWorkingDays(sentDay, 2, 'metropole');
    expect((await previewReminders(env, addWorkingDays(sentDay, 1, 'metropole'))).planned.filter((p) => p.kind === 'VALIDATION')).toEqual([]);
    const r = await run(start);
    expect(r.result.failed).toEqual([]);
    const validation = r.result.sent.filter((s) => s.kind === 'VALIDATION');
    expect(validation.map((s) => s.to)).toEqual(['marie.martin@client-alpha.example']);
    const mail = r.mails.find((m) => m.to === 'marie.martin@client-alpha.example')!;
    expect(mail.subject).toMatch(/^Rappel : CRA novembre 2026 de Jean Dupont à valider/);
    expect(mail.links[0]).toContain('/validation/');
    const event = await env.DB.prepare(`SELECT actor_type AS type, comment FROM timesheet_events WHERE action = 'RELANCE'`).first<{ type: string; comment: string }>();
    expect(event).toEqual({ type: 'systeme', comment: 'Projet Alpha' });
  });

  it('facture échue : rappel au client, avertissement si l’email de facturation manque', async () => {
    await saveReminderSettings(env.DB, { ...ON, consultants: { ...ON.consultants, overdue: false } }, 'u-admin');
    const insert = (id: string, number: string, client: string, mission: string, due: string) =>
      env.DB.prepare(
        `INSERT INTO invoices (id, kind, number, status, client_id, mission_id, month, lines_json, vat_rate, total_ht, total_vat, total_ttc, issue_date, due_date, created_at, updated_at)
         VALUES (?, 'FACTURE', ?, 'EMISE', ?, ?, '2026-10', '[]', 20, 100000, 20000, 120000, '2026-11-01', ?, datetime('now'), datetime('now'))`,
      ).bind(id, number, client, mission, due).run();
    await insert('f1', 'FA-2026-0001', 'c-alpha', 'm-alpha', '2026-11-30');
    await insert('f2', 'FA-2026-0002', 'c-beta', 'm-beta', '2026-11-30');
    await env.DB.prepare(`UPDATE clients SET invoice_email = 'compta@client-alpha.example' WHERE id = 'c-alpha'`).run();

    const preview = await previewReminders(env, '2026-12-01');
    expect(preview.planned.map((p) => [p.kind, p.to])).toEqual([['FACTURE_IMPAYEE', 'compta@client-alpha.example']]);
    expect(preview.warnings).toEqual(['Facture FA-2026-0002 (Client Beta) échue sans email de facturation : renseignez-le sur la fiche client.']);

    const r = await run('2026-12-01');
    const client = r.mails.find((m) => m.to === 'compta@client-alpha.example')!;
    expect(client.subject).toBe('Rappel : facture FA-2026-0001 échue le 30/11/2026');
    expect(r.mails.some((m) => m.to === 'contact@orkidea.fr')).toBe(true); // avertissement à l'admin
    expect((await run('2026-12-07')).result.sent).toEqual([]); // 6 jours
    expect((await run('2026-12-08')).result.sent.map((s) => s.rank)).toEqual([2]);

    // Payée : plus de relance.
    await env.DB.prepare(`UPDATE invoices SET status = 'PAYEE' WHERE id = 'f1'`).run();
    expect((await previewReminders(env, '2026-12-15')).planned).toEqual([]);
  });

  it('aperçu par l’API : jour ouvré, activation, relances prévues', async () => {
    const admin = await login(ADMIN);
    const p = await json<ReminderPreview>(await call(`${BASE}/preview`, { cookie: admin }));
    expect(p.today).toBe(today());
    expect(p.enabled).toBe(false);
    expect(Array.isArray(p.planned)).toBe(true);
  });
});
