import { describe, expect, it } from 'vitest';
import { checkExpense, expenseTotals, needsReceipt, type Expense } from './frais';
import { buildInvoiceLines } from './factures';

const base = { date: '2026-11-12', category: 'TRANSPORT' as const, description: 'Train Paris–Lyon', amountTtc: 12_000, vat: 2_000, missionId: 'm1', rebillable: true };
const expense = (over: Partial<Expense>): Expense => ({ ...base, id: 'e', mission: 'Projet', amountHt: base.amountTtc - base.vat, receipt: null, ...over });

describe('notes de frais', () => {
  it('contrôles de saisie', () => {
    expect(checkExpense(base, '2026-11')).toEqual([]);
    expect(checkExpense({ ...base, date: '2026-12-01' }, '2026-11')).toEqual(['La date doit être dans le mois du CRA']);
    expect(checkExpense({ ...base, vat: 13_000 }, '2026-11')).toEqual(['TVA invalide (de 0 au montant TTC)']);
    expect(checkExpense({ ...base, missionId: null }, '2026-11')).toEqual(['Choisissez la mission pour refacturer la dépense']);
    expect(checkExpense({ ...base, description: ' ', amountTtc: 0, vat: 0 }, '2026-11')).toEqual(['Description obligatoire', 'Montant TTC invalide']);
  });

  it('justificatif attendu sauf pour les indemnités kilométriques ; totaux', () => {
    expect(needsReceipt(expense({}))).toBe(true);
    expect(needsReceipt(expense({ category: 'KILOMETRES' }))).toBe(false);
    expect(needsReceipt(expense({ receipt: { name: 'ticket.jpg', type: 'image/jpeg', size: 10 } }))).toBe(false);
    const list = [expense({}), expense({ id: 'f', rebillable: false, amountTtc: 3_000, vat: 0, amountHt: 3_000, category: 'REPAS' })];
    expect(expenseTotals(list)).toEqual({ ttc: 15_000, vat: 2_000, ht: 13_000, rebillableHt: 10_000, missingReceipts: 2 });
  });

  it('facture du mois : une ligne par frais refacturé, au montant HT', () => {
    const { lines } = buildInvoiceLines({
      month: '2026-11', tjm: 500, activities: [{ label: 'Développement', days: 2 }], onCallDays: 0, interventions: [],
      rates: { daily: null, hourly: null, nightPct: null, weekendPct: null }, region: 'metropole',
      expenses: [{ label: '12/11/2026 – Train Paris–Lyon', amountHt: 10_000 }],
    });
    expect(lines.at(-1)).toEqual({ description: 'Frais refacturés – 12/11/2026 – Train Paris–Lyon', quantity: 1, unit: 'forfait', unitPrice: 10_000 });
  });
});
