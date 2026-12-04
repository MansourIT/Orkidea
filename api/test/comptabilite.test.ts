import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { DEFAULT_ACCOUNTING_SETTINGS, type AccountingPreview } from '../../shared/comptabilite';
import type { Timesheet } from '../../shared/types';
import { ADMIN, CONSULTANT, MONTH, call, json, login } from './helpers';

const BASE = '/api/admin/accounting';

async function issuedInvoice(over: { id: string; number: string; kind?: string; issueDate: string; paidOn?: string | null; ht: number }) {
  const vat = Math.round(over.ht * 0.2);
  const lines = [{ description: 'Développement – novembre 2026', quantity: over.ht < 0 ? -1 : 1, unit: 'forfait', unitPrice: Math.abs(over.ht) }];
  await env.DB.prepare(
    `INSERT INTO invoices (id, kind, number, status, client_id, mission_id, month, lines_json, vat_rate, total_ht, total_vat, total_ttc, issue_date, due_date, paid_on, created_at, updated_at)
     SELECT ?, ?, ?, ?, client_id, id, ?, ?, 20, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now') FROM missions WHERE id = 'm-beta'`,
  )
    .bind(over.id, over.kind ?? 'FACTURE', over.number, over.paidOn ? 'PAYEE' : 'EMISE', MONTH, JSON.stringify(lines), over.ht, vat, over.ht + vat, over.issueDate, over.issueDate, over.paidOn ?? null)
    .run();
}

describe('export comptable', () => {
  it('plan comptable : valeurs par défaut, modification contrôlée, réservé à l’administration', async () => {
    const admin = await login(ADMIN);
    expect(await json(await call(`${BASE}/settings`, { cookie: admin }))).toEqual(DEFAULT_ACCOUNTING_SETTINGS);
    const changed = { ...DEFAULT_ACCOUNTING_SETTINGS, journals: { ...DEFAULT_ACCOUNTING_SETTINGS.journals, sales: 'VE' } };
    expect((await call(`${BASE}/settings`, { method: 'PUT', cookie: admin, body: changed })).status).toBe(200);
    expect(await json(await call(`${BASE}/settings`, { cookie: admin }))).toEqual(changed);
    const bad = { ...changed, accounts: { ...changed.accounts, sales: 'ventes' } };
    expect((await call(`${BASE}/settings`, { method: 'PUT', cookie: admin, body: bad })).status).toBe(400);
    const consultant = await login(CONSULTANT);
    expect((await call(`${BASE}/preview?from=2026-11-01&to=2026-11-30`, { cookie: consultant })).status).toBe(403);
  });

  it('synthèse et fichier : ventes, encaissements lettrés, notes de frais des CRA soumis', async () => {
    // Note de frais sur un CRA soumis (mission Beta, validé automatiquement).
    const consultant = await login(CONSULTANT);
    await call(`/api/expenses/${MONTH}`, { method: 'POST', cookie: consultant, body: { date: `${MONTH}-12`, category: 'TRANSPORT', description: 'Train Paris–Lyon', amountTtc: 120_00, vat: 20_00, missionId: null, rebillable: false } });
    await call(`/api/timesheets/${MONTH}`, { method: 'PUT', cookie: consultant, body: { entries: [{ date: '2026-11-02', activityId: 'a-beta-dev', quantity: 1 }] } });
    expect((await json<Timesheet>(await call(`/api/timesheets/${MONTH}/submit`, { method: 'POST', cookie: consultant }))).status).toBe('VALIDE');

    await issuedInvoice({ id: 'i1', number: 'FA-2026-0001', issueDate: '2026-11-27', paidOn: '2026-11-27', ht: 1_000_00 });
    await issuedInvoice({ id: 'i2', number: 'FA-2026-0002', issueDate: '2026-11-27', ht: 500_00 });
    await issuedInvoice({ id: 'i0', number: 'FA-2026-0000', issueDate: '2026-10-15', ht: 300_00 }); // hors période

    const admin = await login(ADMIN);
    const preview = await json<AccountingPreview>(await call(`${BASE}/preview?from=2026-11-01&to=2026-11-30`, { cookie: admin }));
    expect(preview.fileName).toBe('ORKIDEAFEC20261130.txt');
    expect(preview.journals).toEqual([
      { code: 'VT', label: 'Ventes', entries: 2, debit: 1_800_00, credit: 1_800_00 },
      { code: 'BQ', label: 'Banque', entries: 1, debit: 1_200_00, credit: 1_200_00 },
      { code: 'NDF', label: 'Notes de frais', entries: 1, debit: 120_00, credit: 120_00 },
    ]);
    expect(preview.warnings).toContain('1 note de frais sans justificatif.');
    expect(preview.warnings.some((w) => w.startsWith('SIRET de la société non renseigné'))).toBe(true);

    const file = await call(`${BASE}/export?from=2026-11-01&to=2026-11-30`, { cookie: admin });
    expect(file.headers.get('content-disposition')).toBe('attachment; filename="ORKIDEAFEC20261130.txt"');
    const rows = (await file.text()).trimEnd().split('\r\n').map((r) => r.split('\t'));
    expect(rows).toHaveLength(1 + 6 + 2 + 3);
    const lettered = rows.filter((r) => r[13] === 'A');
    expect(lettered.map((r) => [r[0], r[4], r[8], r[11], r[12], r[14]])).toEqual([
      ['VT', '411000', 'FA-2026-0001', '1200,00', '0,00', '20261127'],
      ['BQ', '411000', 'FA-2026-0001', '0,00', '1200,00', '20261127'],
    ]);
    expect(rows.find((r) => r[0] === 'NDF' && r[4] === '421000')?.slice(6, 12)).toEqual(['SJEANDUPONT', 'Jean Dupont', 'NDF-2026-11-JEANDUPONT', '20261130', 'Notes de frais 2026-11 Jean Dupont', '0,00']);

    expect((await call(`${BASE}/preview?from=2026-12-01&to=2026-11-01`, { cookie: admin })).status).toBe(400);
  });
});
