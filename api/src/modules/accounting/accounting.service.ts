import {
  DEFAULT_ACCOUNTING_SETTINGS, accountingEntries, auxCollisions, fecFile, fecFileName, journalSummaries, unbalancedEntries,
  type AccountingExpenseSheet, type AccountingPreview, type AccountingInvoice, type AccountingSettings,
} from '../../../../shared/comptabilite';
import type { ExpenseCategory } from '../../../../shared/frais';
import type { InvoiceLine } from '../../../../shared/factures';
import { nowIso } from '../../core/clock';
import { fail } from '../../core/errors';
import { loadCompany } from '../settings/settings.repository';
import { AccountingSettingsSchema } from './accounting.schemas';

/** Réglages du plan comptable (clé « comptabilite »), complétés par les valeurs par défaut. */
export async function loadAccountingSettings(db: D1Database): Promise<AccountingSettings> {
  const row = await db.prepare(`SELECT value FROM settings WHERE key = 'comptabilite'`).first<{ value: string }>();
  if (!row) return DEFAULT_ACCOUNTING_SETTINGS;
  try {
    const raw = JSON.parse(row.value) as Partial<AccountingSettings>;
    const d = DEFAULT_ACCOUNTING_SETTINGS;
    const parsed = AccountingSettingsSchema.safeParse({
      journals: { ...d.journals, ...raw.journals },
      accounts: { ...d.accounts, ...raw.accounts, expenses: { ...d.accounts.expenses, ...raw.accounts?.expenses } },
    });
    return parsed.success ? parsed.data : d;
  } catch {
    return DEFAULT_ACCOUNTING_SETTINGS;
  }
}

export async function saveAccountingSettings(db: D1Database, s: AccountingSettings, userId: string): Promise<void> {
  await db
    .prepare(
      `INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('comptabilite', ?1, ?2, ?3)
       ON CONFLICT (key) DO UPDATE SET value = ?1, updated_at = ?2, updated_by = ?3`,
    )
    .bind(JSON.stringify(s), nowIso(), userId)
    .run();
}

interface InvoiceRow {
  number: string;
  kind: 'FACTURE' | 'AVOIR';
  issue_date: string;
  paid_on: string | null;
  client_id: string;
  client: string;
  total_ht: number;
  total_vat: number;
  total_ttc: number;
  lines_json: string;
}

const toInvoice = (r: InvoiceRow): AccountingInvoice => ({
  number: r.number, kind: r.kind, issueDate: r.issue_date, paidOn: r.paid_on, client: { id: r.client_id, name: r.client },
  totalHt: r.total_ht, totalVat: r.total_vat, totalTtc: r.total_ttc, lines: JSON.parse(r.lines_json) as InvoiceLine[],
});

const INVOICES = `SELECT i.number, i.kind, i.issue_date, i.paid_on, i.client_id, cl.name AS client, i.total_ht, i.total_vat, i.total_ttc, i.lines_json
  FROM invoices i JOIN clients cl ON cl.id = i.client_id WHERE i.number IS NOT NULL`;

function checkPeriod(from: string, to: string): void {
  if (from > to) throw fail(400, 'Période invalide : la date de début est après la date de fin');
  if (Date.parse(to) - Date.parse(from) > 366 * 86_400_000) throw fail(400, 'Période trop longue : un an au plus');
}

/** Données et écritures de la période (bornes incluses). */
async function build(db: D1Database, from: string, to: string) {
  checkPeriod(from, to);
  const [settings, company, issued, paid, expenseRows, drafts, pendingSheets] = await Promise.all([
    loadAccountingSettings(db),
    loadCompany(db),
    db.prepare(`${INVOICES} AND i.issue_date BETWEEN ? AND ? ORDER BY i.issue_date, i.number`).bind(from, to).all<InvoiceRow>(),
    db.prepare(`${INVOICES} AND i.status = 'PAYEE' AND i.paid_on BETWEEN ? AND ? ORDER BY i.paid_on, i.number`).bind(from, to).all<InvoiceRow>(),
    // Notes de frais des CRA soumis (non modifiables) dont le mois se termine dans la période.
    db
      .prepare(
        `SELECT t.id AS timesheetId, t.month, u.id AS userId, u.name AS consultant, e.category, e.description, e.date, e.amount_ttc AS amountTtc, e.vat,
                (e.receipt_key IS NULL AND e.category <> 'KILOMETRES') AS missingReceipt
         FROM expenses e JOIN timesheets t ON t.id = e.timesheet_id JOIN users u ON u.id = t.consultant_id
         WHERE t.status IN ('SOUMIS', 'VALIDE', 'CLOTURE') AND date(t.month || '-01', '+1 month', '-1 day') BETWEEN ? AND ?
         ORDER BY t.month, u.name, e.date`,
      )
      .bind(from, to)
      .all<{ timesheetId: string; month: string; userId: string; consultant: string; category: ExpenseCategory; description: string; date: string; amountTtc: number; vat: number; missingReceipt: number }>(),
    db.prepare(`SELECT COUNT(*) AS n FROM invoices WHERE status = 'BROUILLON' AND month BETWEEN substr(?, 1, 7) AND substr(?, 1, 7)`).bind(from, to).first<{ n: number }>(),
    db
      .prepare(
        `SELECT COUNT(DISTINCT t.id) AS n FROM expenses e JOIN timesheets t ON t.id = e.timesheet_id
         WHERE t.status IN ('BROUILLON', 'REJETE') AND date(t.month || '-01', '+1 month', '-1 day') BETWEEN ? AND ?`,
      )
      .bind(from, to)
      .first<{ n: number }>(),
  ]);

  const sheets = new Map<string, AccountingExpenseSheet>();
  let missingReceipts = 0;
  for (const r of expenseRows.results) {
    const s = sheets.get(r.timesheetId) ?? { timesheetId: r.timesheetId, month: r.month, consultant: { id: r.userId, name: r.consultant }, expenses: [] };
    s.expenses.push({ category: r.category, description: r.description, date: r.date, amountTtc: r.amountTtc, vat: r.vat });
    sheets.set(r.timesheetId, s);
    if (r.missingReceipt) missingReceipts++;
  }
  const invoices = issued.results.map(toInvoice);
  const payments = paid.results.map(toInvoice);
  const lines = accountingEntries({ invoices, payments, expenseSheets: [...sheets.values()] }, settings);

  const warnings: string[] = [];
  if (!company.siret.replace(/\D/g, '')) warnings.push('SIRET de la société non renseigné (Paramètres → Société) : le nom du fichier ne porte pas le SIREN.');
  if (drafts?.n) warnings.push(`${drafts.n} facture${drafts.n > 1 ? 's' : ''} en brouillon sur la période, non exportée${drafts.n > 1 ? 's' : ''} tant qu'elle${drafts.n > 1 ? 's ne sont' : ' n’est'} pas émise${drafts.n > 1 ? 's' : ''}.`);
  if (pendingSheets?.n) warnings.push(`${pendingSheets.n} CRA avec notes de frais pas encore soumis${pendingSheets.n > 1 ? '' : ''} : leurs dépenses ne sont pas exportées.`);
  if (missingReceipts) warnings.push(`${missingReceipts} note${missingReceipts > 1 ? 's' : ''} de frais sans justificatif.`);
  warnings.push(
    ...auxCollisions([
      ...[...invoices, ...payments].map((i) => ({ ...i.client, prefix: 'C' })),
      ...[...sheets.values()].map((s) => ({ ...s.consultant, prefix: 'S' })),
    ]),
  );
  const unbalanced = unbalancedEntries(lines);
  if (unbalanced.length) warnings.push(`Écritures déséquilibrées : ${unbalanced.join(', ')}.`);
  return { lines, warnings, fileName: fecFileName(company.siret, to) };
}

export async function accountingPreview(db: D1Database, from: string, to: string): Promise<AccountingPreview> {
  const { lines, warnings, fileName } = await build(db, from, to);
  return { from, to, fileName, journals: journalSummaries(lines), lines: lines.length, warnings };
}

export async function accountingFile(db: D1Database, from: string, to: string): Promise<{ name: string; body: string }> {
  const { lines, fileName } = await build(db, from, to);
  return { name: fileName, body: fecFile(lines, to) };
}
