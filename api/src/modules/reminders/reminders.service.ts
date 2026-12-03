import { addMonths, monthName, monthOf, todayInParis } from '../../../../shared/dates';
import { formatCents } from '../../../../shared/factures';
import type { HolidayRegion } from '../../../../shared/holidays';
import {
  addWorkingDays,
  dueRank,
  isWorkingDay,
  monthEndReminderDate,
  REMINDER_KIND_LABELS,
  type PlannedReminder,
  type ReminderPreview,
  type ReminderRun,
  type ReminderSettings,
  type SentReminder,
} from '../../../../shared/relances';
import { submissionDeadline } from '../../../../shared/submission';
import { nowIso } from '../../core/clock';
import { button, escapeHtml, layout, sendMail, type Mail } from '../../core/mail';
import type { Bindings } from '../../env';
import { resendValidations } from '../admin/admin.service';
import { loadInvoiceSettings, loadSettings } from '../settings/settings.repository';
import { loadReminderSettings } from './reminders.settings';
export { loadReminderSettings, saveReminderSettings } from './reminders.settings';

// ---------------------------------------------------------------- Planification

interface Candidate extends PlannedReminder {
  /** Construit l'email au moment de l'envoi (les relances de validation régénèrent les liens). */
  build: () => Promise<Mail[]>;
}

interface Ctx {
  env: Bindings;
  db: D1Database;
  today: string;
  region: HolidayRegion;
  settings: ReminderSettings;
}

/** Date à Paris d'un horodatage ISO ou SQLite (« YYYY-MM-DD HH:MM:SS », en UTC). */
const parisDay = (ts: string) => todayInParis(new Date(ts.includes('T') ? ts : `${ts.replace(' ', 'T')}Z`));

async function sentCounts(db: D1Database): Promise<Map<string, { count: number; last: string | null }>> {
  const { results } = await db.prepare('SELECT series, COUNT(*) AS n, MAX(day) AS last FROM reminders GROUP BY series').all<{ series: string; n: number; last: string | null }>();
  return new Map(results.map((r) => [r.series, { count: r.n, last: r.last }]));
}

const craLink = (env: Bindings, month: string) => `${env.APP_URL}/saisie/${month}`;

/** Consultants actifs avec une mission sur le mois, et le statut de leur CRA. */
async function consultantsOf(db: D1Database, month: string) {
  const first = `${month}-01`;
  const last = `${month}-31`;
  const { results } = await db
    .prepare(
      `SELECT u.id, u.name, u.email, t.id AS timesheetId, t.status FROM users u
       LEFT JOIN timesheets t ON t.consultant_id = u.id AND t.month = ?
       WHERE u.role = 'consultant' AND u.active = 1
         AND EXISTS (SELECT 1 FROM missions m WHERE m.consultant_id = u.id AND m.active = 1 AND m.start_date <= ? AND (m.end_date IS NULL OR m.end_date >= ?))
       ORDER BY u.name`,
    )
    .bind(month, last, first)
    .all<{ id: string; name: string; email: string; timesheetId: string | null; status: string | null }>();
  return results;
}

const notSubmitted = (status: string | null) => !status || status === 'BROUILLON';

async function plan(ctx: Ctx): Promise<{ candidates: Candidate[]; warnings: string[] }> {
  const { db, env, today, region, settings: s } = ctx;
  const sent = await sentCounts(db);
  const counts = (series: string) => sent.get(series) ?? { count: 0, last: null };
  const out: Candidate[] = [];
  const warnings: string[] = [];
  const add = (c: Omit<Candidate, 'rank'>, start: string, every: number, unit: 'working' | 'calendar') => {
    const rank = dueRank(today, start, counts(c.series), every, c.max, unit, region);
    if (rank) out.push({ ...c, rank });
  };

  // Consultants : rappel de fin de mois (une fois), CRA du mois précédent en retard.
  const month = monthOf(today);
  if (s.consultants.monthEnd) {
    const day = monthEndReminderDate(month, region);
    if (day && today >= day) {
      for (const u of (await consultantsOf(db, month)).filter((x) => notSubmitted(x.status))) {
        add(
          {
            series: `fin:${u.id}:${month}`, max: 1, kind: 'FIN_DE_MOIS', to: u.email, label: `${u.name} · ${monthName(month)}`, refId: u.timesheetId,
            build: async () => [{
              to: u.email, toName: u.name, subject: `Votre CRA de ${monthName(month)} : pensez à le compléter`,
              html: layout('Fin de mois', `<p>Bonjour ${escapeHtml(u.name)},</p><p>Le mois de <b>${monthName(month)}</b> se termine : pensez à compléter et soumettre votre compte rendu d’activité.</p>${button(craLink(env, month), 'Saisir mon CRA')}`),
            }],
          },
          day, 1, 'working',
        );
      }
    }
  }
  if (s.consultants.overdue) {
    const prev = addMonths(month, -1);
    const deadline = submissionDeadline(prev, (await loadSettings(db)).submission, region);
    for (const u of (await consultantsOf(db, prev)).filter((x) => notSubmitted(x.status))) {
      const series = `retard:${u.id}:${prev}`;
      add(
        {
          series, max: s.consultants.max, kind: 'CRA_EN_RETARD', to: u.email, label: `${u.name} · ${monthName(prev)}`, refId: u.timesheetId,
          build: async () => {
            const rank = counts(series).count + 1;
            return [{
              to: u.email, toName: u.name,
              subject: `${rank === s.consultants.max ? 'Dernier rappel' : 'Rappel'} : CRA de ${monthName(prev)} à soumettre`,
              html: layout('CRA à soumettre', `<p>Bonjour ${escapeHtml(u.name)},</p><p>Votre compte rendu d’activité de <b>${monthName(prev)}</b> n’est pas encore soumis (date limite : ${deadline.split('-').reverse().join('/')}).</p>${button(craLink(env, prev), 'Compléter et soumettre')}`),
            }];
          },
        },
        deadline, s.consultants.everyDays, 'working',
      );
    }
  }
  if (s.consultants.rejected) {
    const { results } = await db
      .prepare(
        `SELECT t.id, t.month, t.updated_at AS rejectedAt, u.name, u.email,
           (SELECT comment FROM timesheet_events e WHERE e.timesheet_id = t.id AND e.action = 'REJET_CLIENT' ORDER BY e.created_at DESC LIMIT 1) AS reason
         FROM timesheets t JOIN users u ON u.id = t.consultant_id WHERE t.status = 'REJETE' AND u.active = 1`,
      )
      .all<{ id: string; month: string; rejectedAt: string; name: string; email: string; reason: string | null }>();
    for (const t of results) {
      const day = parisDay(t.rejectedAt);
      add(
        {
          series: `rejet:${t.id}:${day}`, max: s.consultants.max, kind: 'CRA_REJETE', to: t.email, label: `${t.name} · ${monthName(t.month)}`, refId: t.id,
          build: async () => [{
            to: t.email, toName: t.name, subject: `Rappel : CRA de ${monthName(t.month)} à corriger`,
            html: layout('CRA à corriger', `<p>Bonjour ${escapeHtml(t.name)},</p><p>Votre CRA de <b>${monthName(t.month)}</b> a été rejeté et attend votre correction.${t.reason ? `</p><p>Motif : « ${escapeHtml(t.reason)} »` : ''}</p>${button(craLink(env, t.month), 'Corriger mon CRA')}`),
          }],
        },
        addWorkingDays(day, 1, region), s.consultants.everyDays, 'working',
      );
    }
  }

  // Valideurs clients : nouveaux liens, comme le bouton « Relancer ».
  if (s.validators.enabled) {
    const { results } = await db
      .prepare(
        `SELECT t.id, t.month, u.name, MIN(v.created_at) AS since, GROUP_CONCAT(DISTINCT v.validator_email) AS emails
         FROM validations v JOIN timesheets t ON t.id = v.timesheet_id JOIN users u ON u.id = t.consultant_id
         WHERE v.status = 'EN_ATTENTE' AND t.status = 'SOUMIS' GROUP BY t.id`,
      )
      .all<{ id: string; month: string; name: string; since: string; emails: string }>();
    for (const t of results) {
      add(
        {
          series: `valid:${t.id}`, max: s.validators.max, kind: 'VALIDATION', to: t.emails, label: `${t.name} · ${monthName(t.month)}`, refId: t.id,
          build: async () => {
            const settings = await loadSettings(db);
            const mails = await resendValidations({ db, settings, today, appUrl: env.APP_URL }, { id: 'relance-automatique' }, t.id, 'systeme');
            return mails.map((m) => ({ ...m, subject: `Rappel : ${m.subject}` }));
          },
        },
        addWorkingDays(parisDay(t.since), s.validators.afterDays, region), s.validators.everyDays, 'working',
      );
    }
  }

  // Factures échues non payées : rappel au client (email de facturation).
  if (s.invoices.enabled) {
    const iban = (await loadInvoiceSettings(db)).iban;
    const { results } = await db
      .prepare(
        `SELECT i.id, i.number, i.due_date AS dueDate, i.total_ttc AS total, c.name AS client, c.invoice_email AS email
         FROM invoices i JOIN clients c ON c.id = i.client_id
         WHERE i.kind = 'FACTURE' AND i.status IN ('EMISE', 'ENVOYEE') AND i.due_date IS NOT NULL AND i.due_date < ?`,
      )
      .bind(today)
      .all<{ id: string; number: string; dueDate: string; total: number; client: string; email: string | null }>();
    for (const f of results) {
      const start = new Date(Date.parse(`${f.dueDate}T12:00:00Z`) + s.invoices.afterDueDays * 86_400_000).toISOString().slice(0, 10);
      if (!f.email) {
        if (today >= start) warnings.push(`Facture ${f.number} (${f.client}) échue sans email de facturation : renseignez-le sur la fiche client.`);
        continue;
      }
      const due = f.dueDate.split('-').reverse().join('/');
      add(
        {
          series: `facture:${f.id}`, max: s.invoices.max, kind: 'FACTURE_IMPAYEE', to: f.email, label: `${f.number} · ${f.client} · ${formatCents(f.total)}`, refId: f.id,
          build: async () => [{
            to: f.email!, subject: `Rappel : facture ${f.number} échue le ${due}`,
            html: layout('Rappel de paiement', `<p>Bonjour,</p><p>Sauf erreur de notre part, la facture <b>${escapeHtml(f.number)}</b> d’un montant de <b>${formatCents(f.total)}</b> TTC, échue le ${due}, reste impayée.</p>${iban ? `<p>Règlement par virement : IBAN ${escapeHtml(iban)}.</p>` : ''}<p>Si le paiement est en cours, merci de ne pas tenir compte de ce message.</p>`),
          }],
        },
        start, s.invoices.everyDays, 'calendar',
      );
    }
  }
  return { candidates: out, warnings };
}

const strip = ({ build: _b, ...r }: Candidate): PlannedReminder => r;

async function context(env: Bindings, today: string): Promise<Ctx> {
  const [settings, app] = await Promise.all([loadReminderSettings(env.DB), loadSettings(env.DB)]);
  return { env, db: env.DB, today, region: app.calendar.holidayRegion, settings };
}

/** Aperçu : ce qui partirait aujourd'hui, sans rien envoyer. */
export async function previewReminders(env: Bindings, today: string): Promise<ReminderPreview> {
  const ctx = await context(env, today);
  const { candidates, warnings } = await plan(ctx);
  return { today, workingDay: isWorkingDay(today, ctx.region), enabled: ctx.settings.enabled, planned: candidates.map(strip), warnings };
}

/**
 * Envoi des relances dues : jours ouvrés seulement, si activées. Chaque envoi est journalisé ;
 * la clé (série, rang) empêche un second envoi le même jour. Copie à l'administration en fin de série.
 */
export async function runReminders(env: Bindings, today: string): Promise<ReminderRun> {
  const ctx = await context(env, today);
  if (!ctx.settings.enabled) return { sent: [], failed: [], skipped: 'Relances désactivées' };
  if (!isWorkingDay(today, ctx.region)) return { sent: [], failed: [], skipped: 'Jour non ouvré' };
  const { candidates, warnings } = await plan(ctx);
  const sent: PlannedReminder[] = [];
  const failed: ReminderRun['failed'] = [];
  for (const c of candidates) {
    // Réservation d'abord : une exécution concurrente ne renverra pas la même relance.
    const reserved = await ctx.db
      .prepare('INSERT OR IGNORE INTO reminders (series, rank, kind, target, label, ref_id, day, sent_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(c.series, c.rank, c.kind, c.to, c.label, c.refId, ctx.today, nowIso())
      .run();
    if (!reserved.meta.changes) continue;
    try {
      for (const mail of await c.build()) await sendMail(env, mail);
      sent.push(strip(c));
    } catch (err) {
      await ctx.db.prepare('DELETE FROM reminders WHERE series = ? AND rank = ?').bind(c.series, c.rank).run();
      failed.push({ reminder: strip(c), error: err instanceof Error ? err.message : String(err) });
    }
  }
  const last = sent.filter((r) => r.rank === r.max);
  if (ctx.settings.copyAdmin && (last.length || warnings.length || failed.length)) {
    const { results: admins } = await ctx.db.prepare(`SELECT email, name FROM users WHERE role = 'admin' AND active = 1`).all<{ email: string; name: string }>();
    const items = (rs: PlannedReminder[]) => rs.map((r) => `<li>${escapeHtml(REMINDER_KIND_LABELS[r.kind])} : ${escapeHtml(r.label)} (${escapeHtml(r.to)})</li>`).join('');
    const html = layout(
      'Relances automatiques',
      `${last.length ? `<p>Dernière relance envoyée, sans effet jusqu’ici :</p><ul>${items(last)}</ul>` : ''}
       ${failed.length ? `<p>Envois en échec (nouvel essai au prochain passage) :</p><ul>${items(failed.map((f) => f.reminder))}</ul>` : ''}
       ${warnings.length ? `<p>À traiter :</p><ul>${warnings.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}</ul>` : ''}
       ${button(`${env.APP_URL}/admin?onglet=relances`, 'Voir les relances')}`,
    );
    for (const a of admins) {
      await sendMail(env, { to: a.email, toName: a.name, subject: 'Relances automatiques : points à suivre', html }).catch((err: Error) => console.error(`Copie admin des relances : ${err.message}`));
    }
  }
  return { sent, failed, skipped: null };
}

export async function reminderHistory(db: D1Database, limit = 100): Promise<SentReminder[]> {
  const { results } = await db
    .prepare('SELECT series, rank, kind, target AS "to", label, ref_id AS refId, sent_at AS sentAt FROM reminders ORDER BY sent_at DESC, rank DESC LIMIT ?')
    .bind(limit)
    .all<Omit<SentReminder, 'max'>>();
  const s = await loadReminderSettings(db);
  const max = (k: SentReminder['kind']) => (k === 'FIN_DE_MOIS' ? 1 : k === 'VALIDATION' ? s.validators.max : k === 'FACTURE_IMPAYEE' ? s.invoices.max : s.consultants.max);
  return results.map((r) => ({ ...r, max: max(r.kind) }));
}

/** Dernière relance par CRA (colonne « Dernière relance » de l'écran CRA du mois). */
export async function lastReminderByTimesheet(db: D1Database, ids: string[]): Promise<Map<string, { rank: number; sentAt: string }>> {
  if (!ids.length) return new Map();
  const { results } = await db
    .prepare(`SELECT ref_id AS id, rank, MAX(sent_at) AS sentAt FROM reminders WHERE ref_id IN (${ids.map(() => '?').join(',')}) GROUP BY ref_id`)
    .bind(...ids)
    .all<{ id: string; rank: number; sentAt: string }>();
  return new Map(results.map((r) => [r.id, r]));
}
