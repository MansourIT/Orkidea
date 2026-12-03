import { RECEIPT_MAX_BYTES, RECEIPT_TYPES, checkExpense, type Expense, type ExpenseInput, type ExpenseList } from '../../../../shared/frais';
import { EDITABLE_STATUSES } from '../../../../shared/types';
import { nowIso } from '../../core/clock';
import { newId } from '../../core/crypto';
import { fail } from '../../core/errors';
import { getOrCreateTimesheet, getTimesheetById, getTimesheetRow, type TimesheetRow } from '../timesheets/timesheets.repository';

interface Row {
  id: string;
  date: string;
  category: Expense['category'];
  description: string;
  amountTtc: number;
  vat: number;
  missionId: string | null;
  mission: string | null;
  rebillable: number;
  receiptKey: string | null;
  receiptName: string | null;
  receiptType: string | null;
  receiptSize: number | null;
}

const COLUMNS = `e.id, e.date, e.category, e.description, e.amount_ttc AS amountTtc, e.vat, e.mission_id AS missionId, m.label AS mission,
  e.rebillable, e.receipt_key AS receiptKey, e.receipt_name AS receiptName, e.receipt_type AS receiptType, e.receipt_size AS receiptSize`;

const toExpense = (r: Row): Expense => ({
  id: r.id, date: r.date, category: r.category, description: r.description, amountTtc: r.amountTtc, vat: r.vat, amountHt: r.amountTtc - r.vat,
  missionId: r.missionId, mission: r.mission, rebillable: !!r.rebillable,
  receipt: r.receiptKey ? { name: r.receiptName ?? 'justificatif', type: r.receiptType ?? 'application/octet-stream', size: r.receiptSize ?? 0 } : null,
});

export async function expensesOf(db: D1Database, timesheetId: string): Promise<Expense[]> {
  const { results } = await db
    .prepare(`SELECT ${COLUMNS} FROM expenses e LEFT JOIN missions m ON m.id = e.mission_id WHERE e.timesheet_id = ? ORDER BY e.date, e.created_at`)
    .bind(timesheetId)
    .all<Row>();
  return results.map(toExpense);
}

/** Notes de frais du mois pour le consultant (liste vide si le CRA n'existe pas encore). */
export async function listExpenses(db: D1Database, userId: string, month: string): Promise<ExpenseList> {
  const ts = await getTimesheetRow(db, userId, month);
  return { month, editable: !ts || EDITABLE_STATUSES.includes(ts.status), expenses: ts ? await expensesOf(db, ts.id) : [] };
}

async function editableTimesheet(db: D1Database, userId: string, month: string): Promise<TimesheetRow> {
  const ts = await getOrCreateTimesheet(db, userId, month);
  if (!EDITABLE_STATUSES.includes(ts.status)) throw fail(409, 'Le CRA de ce mois est soumis : les notes de frais ne sont plus modifiables');
  return ts;
}

async function checkInput(db: D1Database, userId: string, month: string, e: ExpenseInput): Promise<void> {
  const errors = checkExpense(e, month);
  if (e.missionId && !(await db.prepare('SELECT 1 FROM missions WHERE id = ? AND consultant_id = ?').bind(e.missionId, userId).first())) {
    errors.push('Mission inconnue');
  }
  if (errors.length) throw fail(400, 'Note de frais invalide', { details: errors });
}

async function requireExpense(db: D1Database, timesheetId: string, id: string): Promise<Row & { receiptKey: string | null }> {
  const r = await db.prepare(`SELECT ${COLUMNS} FROM expenses e LEFT JOIN missions m ON m.id = e.mission_id WHERE e.id = ? AND e.timesheet_id = ?`).bind(id, timesheetId).first<Row>();
  if (!r) throw fail(404, 'Note de frais introuvable');
  return r;
}

export async function createExpense(db: D1Database, userId: string, month: string, e: ExpenseInput): Promise<Expense> {
  await checkInput(db, userId, month, e);
  const ts = await editableTimesheet(db, userId, month);
  const id = newId();
  const now = nowIso();
  await db
    .prepare(
      `INSERT INTO expenses (id, timesheet_id, date, category, description, amount_ttc, vat, mission_id, rebillable, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(id, ts.id, e.date, e.category, e.description.trim(), e.amountTtc, e.vat, e.missionId, e.rebillable ? 1 : 0, now, now)
    .run();
  return toExpense(await requireExpense(db, ts.id, id));
}

export async function updateExpense(db: D1Database, userId: string, month: string, id: string, e: ExpenseInput): Promise<Expense> {
  await checkInput(db, userId, month, e);
  const ts = await editableTimesheet(db, userId, month);
  await requireExpense(db, ts.id, id);
  await db
    .prepare(
      `UPDATE expenses SET date = ?, category = ?, description = ?, amount_ttc = ?, vat = ?, mission_id = ?, rebillable = ?, updated_at = ?
       WHERE id = ?`,
    )
    .bind(e.date, e.category, e.description.trim(), e.amountTtc, e.vat, e.missionId, e.rebillable ? 1 : 0, nowIso(), id)
    .run();
  return toExpense(await requireExpense(db, ts.id, id));
}

export async function deleteExpense(db: D1Database, bucket: R2Bucket, userId: string, month: string, id: string): Promise<void> {
  const ts = await editableTimesheet(db, userId, month);
  const r = await requireExpense(db, ts.id, id);
  await db.prepare('DELETE FROM expenses WHERE id = ?').bind(id).run();
  if (r.receiptKey) await bucket.delete(r.receiptKey);
}

/** Dépôt du justificatif (remplace le précédent) : photo ou PDF, 5 Mo au plus. */
export async function uploadReceipt(db: D1Database, bucket: R2Bucket, userId: string, month: string, id: string, file: { data: Uint8Array; type: string; name: string }): Promise<Expense> {
  const ts = await editableTimesheet(db, userId, month);
  const r = await requireExpense(db, ts.id, id);
  const type = file.type.split(';')[0].trim().toLowerCase();
  if (!(RECEIPT_TYPES as readonly string[]).includes(type)) throw fail(415, 'Justificatif : photo (JPEG, PNG, WebP) ou PDF');
  if (!file.data.byteLength) throw fail(400, 'Fichier vide');
  if (file.data.byteLength > RECEIPT_MAX_BYTES) throw fail(413, 'Justificatif trop lourd (5 Mo au plus)');
  const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' }[type];
  const key = `frais/${ts.id}/${id}.${ext}`;
  await bucket.put(key, file.data, { httpMetadata: { contentType: type } });
  if (r.receiptKey && r.receiptKey !== key) await bucket.delete(r.receiptKey);
  const name = file.name.replace(/[^\p{L}\p{N} ._()-]/gu, '_').slice(0, 120) || `justificatif.${ext}`;
  await db
    .prepare('UPDATE expenses SET receipt_key = ?, receipt_name = ?, receipt_type = ?, receipt_size = ?, updated_at = ? WHERE id = ?')
    .bind(key, name, type, file.data.byteLength, nowIso(), id)
    .run();
  return toExpense(await requireExpense(db, ts.id, id));
}

async function receiptOf(db: D1Database, bucket: R2Bucket, timesheetId: string, id: string) {
  const r = await requireExpense(db, timesheetId, id);
  if (!r.receiptKey) throw fail(404, 'Aucun justificatif');
  const obj = await bucket.get(r.receiptKey);
  if (!obj) throw fail(404, 'Justificatif introuvable');
  return { body: obj.body, type: r.receiptType ?? 'application/octet-stream', name: r.receiptName ?? 'justificatif' };
}

/** Justificatif pour le consultant (son CRA). */
export async function ownReceipt(db: D1Database, bucket: R2Bucket, userId: string, month: string, id: string) {
  const ts = await getTimesheetRow(db, userId, month);
  if (!ts) throw fail(404, 'Note de frais introuvable');
  return receiptOf(db, bucket, ts.id, id);
}

/** Notes de frais d'un CRA pour l'administration. */
export async function adminExpenses(db: D1Database, timesheetId: string): Promise<Expense[]> {
  if (!(await getTimesheetById(db, timesheetId))) throw fail(404, 'CRA introuvable');
  return expensesOf(db, timesheetId);
}

export async function adminReceipt(db: D1Database, bucket: R2Bucket, timesheetId: string, id: string) {
  return receiptOf(db, bucket, timesheetId, id);
}

/** Dépenses refacturables d'une mission pour un CRA (lignes de facture, montant HT). */
export async function rebillableExpenses(db: D1Database, timesheetId: string, missionId: string): Promise<{ label: string; amountHt: number }[]> {
  const { results } = await db
    .prepare('SELECT date, category, description, amount_ttc - vat AS amountHt FROM expenses WHERE timesheet_id = ? AND mission_id = ? AND rebillable = 1 ORDER BY date')
    .bind(timesheetId, missionId)
    .all<{ date: string; category: string; description: string; amountHt: number }>();
  return results.map((r) => ({ label: `${r.date.split('-').reverse().join('/')} – ${r.description}`, amountHt: r.amountHt }));
}
