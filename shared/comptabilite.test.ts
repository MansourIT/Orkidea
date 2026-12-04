import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ACCOUNTING_SETTINGS as S, accountingEntries, auxCode, auxCollisions, fecFile, fecFileName, journalSummaries, letterCode, unbalancedEntries,
  type AccountingInvoice,
} from './comptabilite';

const alpha = { id: 'c1', name: 'Client Alpha' };
const invoice: AccountingInvoice = {
  number: 'FA-2026-0001', kind: 'FACTURE', issueDate: '2026-11-30', paidOn: '2026-12-15', client: alpha,
  totalHt: 1_200_00, totalVat: 240_00, totalTtc: 1_440_00,
  lines: [
    { description: 'Développement – novembre 2026', quantity: 2, unit: 'jour', unitPrice: 550_00 },
    { description: 'Frais refacturés – 12/11/2026 – Train', quantity: 1, unit: 'forfait', unitPrice: 100_00 },
  ],
};
const credit: AccountingInvoice = {
  ...invoice, number: 'AV-2026-0001', kind: 'AVOIR', issueDate: '2026-12-02', paidOn: null, totalHt: -1_100_00, totalVat: -220_00, totalTtc: -1_320_00,
  lines: [{ description: 'Développement – novembre 2026', quantity: -2, unit: 'jour', unitPrice: 550_00 }],
};
const sheet = {
  timesheetId: 't1', month: '2026-11', consultant: { id: 'u1', name: 'Jean Dupont' },
  expenses: [
    { category: 'TRANSPORT' as const, description: 'Train', date: '2026-11-12', amountTtc: 120_00, vat: 20_00 },
    { category: 'KILOMETRES' as const, description: 'Trajet', date: '2026-11-20', amountTtc: 45_60, vat: 0 },
  ],
};

describe('export comptable', () => {
  it('facture : client au débit TTC, prestations et frais refacturés au crédit HT, TVA collectée', () => {
    const lines = accountingEntries({ invoices: [invoice], payments: [], expenseSheets: [] }, S);
    expect(lines.map((l) => [l.account, l.auxAccount, l.debit, l.credit])).toEqual([
      ['411000', 'CCLIENTALPHA', 1_440_00, 0],
      ['706000', '', 0, 1_100_00],
      ['708500', '', 0, 100_00],
      ['445710', '', 0, 240_00],
    ]);
    expect(new Set(lines.map((l) => l.entryNumber))).toEqual(new Set(['VT00001']));
    expect(unbalancedEntries(lines)).toEqual([]);
  });

  it('avoir : sens inversé ; paiement lettré avec la facture du même export', () => {
    const lines = accountingEntries({ invoices: [invoice, credit], payments: [invoice], expenseSheets: [] }, S);
    const av = lines.filter((l) => l.pieceRef === 'AV-2026-0001');
    expect(av.map((l) => [l.account, l.debit, l.credit])).toEqual([['411000', 0, 1_320_00], ['706000', 1_100_00, 0], ['445710', 220_00, 0]]);
    const bq = lines.filter((l) => l.journal === 'BQ');
    expect(bq.map((l) => [l.account, l.debit, l.credit, l.letter])).toEqual([['512000', 1_440_00, 0, ''], ['411000', 0, 1_440_00, 'A']]);
    expect(lines.find((l) => l.journal === 'VT' && l.account === '411000' && l.pieceRef === 'FA-2026-0001')).toMatchObject({ letter: 'A', letterDate: '2026-12-15' });
    expect(unbalancedEntries(lines)).toEqual([]);
    expect(journalSummaries(lines)).toEqual([
      { code: 'VT', label: 'Ventes', entries: 2, debit: 1_440_00 + 1_320_00, credit: 1_440_00 + 1_320_00 },
      { code: 'BQ', label: 'Banque', entries: 1, debit: 1_440_00, credit: 1_440_00 },
    ]);
  });

  it('paiement d’une facture émise avant la période : pas de lettrage', () => {
    const lines = accountingEntries({ invoices: [], payments: [invoice], expenseSheets: [] }, S);
    expect(lines.every((l) => l.letter === '')).toBe(true);
  });

  it('notes de frais : charges HT, TVA déductible, consultant au crédit TTC, datée du dernier jour du mois', () => {
    const lines = accountingEntries({ invoices: [], payments: [], expenseSheets: [sheet] }, S);
    expect(lines.map((l) => [l.account, l.auxAccount, l.debit, l.credit])).toEqual([
      ['625100', '', 100_00, 0],
      ['445660', '', 20_00, 0],
      ['625100', '', 45_60, 0],
      ['421000', 'SJEANDUPONT', 0, 165_60],
    ]);
    expect(lines[0]).toMatchObject({ date: '2026-11-30', pieceRef: 'NDF-2026-11-JEANDUPONT', entryNumber: 'NDF00001' });
    expect(unbalancedEntries(lines)).toEqual([]);
  });

  it('fichier FEC : 18 colonnes, tabulations, montants à virgule, dates AAAAMMJJ', () => {
    const file = fecFile(accountingEntries({ invoices: [invoice], payments: [], expenseSheets: [] }, S), '2026-12-31');
    const rows = file.trimEnd().split('\r\n').map((r) => r.split('\t'));
    expect(rows[0]).toHaveLength(18);
    expect(rows[0][0]).toBe('JournalCode');
    expect(rows[1]).toEqual(['VT', 'Ventes', 'VT00001', '20261130', '411000', 'Clients', 'CCLIENTALPHA', 'Client Alpha', 'FA-2026-0001', '20261130', 'Facture FA-2026-0001 Client Alpha', '1440,00', '0,00', '', '', '20261231', '', '']);
    expect(fecFileName('123 456 789 00012', '2026-12-31')).toBe('123456789FEC20261231.txt');
    expect(fecFileName('', '2026-12-31')).toBe('ORKIDEAFEC20261231.txt');
  });

  it('codes auxiliaires et lettrage', () => {
    expect(auxCode('C', 'Société Générale & Cie')).toBe('CSOCIETEGENER');
    expect([0, 25, 26, 27, 701].map(letterCode)).toEqual(['A', 'Z', 'AA', 'AB', 'ZZ']);
    expect(auxCollisions([{ id: '1', name: 'Alpha SA', prefix: 'C' }, { id: '2', name: 'ALPHA S.A.', prefix: 'C' }, { id: '1', name: 'Alpha SA', prefix: 'C' }])).toEqual([
      'Alpha SA et ALPHA S.A. ont le même code auxiliaire CALPHASA',
    ]);
  });
});
