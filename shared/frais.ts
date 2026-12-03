/** Notes de frais : catégories, types et règles partagés par l'API et le front. Montants en centimes. */

export type ExpenseCategory = 'TRANSPORT' | 'KILOMETRES' | 'REPAS' | 'HEBERGEMENT' | 'AUTRE';

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  TRANSPORT: 'Transport (train, avion, taxi)',
  KILOMETRES: 'Indemnités kilométriques',
  REPAS: 'Repas',
  HEBERGEMENT: 'Hébergement',
  AUTRE: 'Autre',
};

/** Justificatifs acceptés : photo du ticket ou PDF, 5 Mo au plus. */
export const RECEIPT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;
export const RECEIPT_MAX_BYTES = 5 * 1024 * 1024;

export interface ExpenseInput {
  date: string;
  category: ExpenseCategory;
  description: string;
  /** Montant payé, TTC. */
  amountTtc: number;
  /** TVA récupérable figurant sur le justificatif (0 si aucune). */
  vat: number;
  /** Mission concernée (obligatoire pour refacturer). */
  missionId: string | null;
  /** Refacturée au client sur la facture du mois de la mission. */
  rebillable: boolean;
}

export interface Expense extends ExpenseInput {
  id: string;
  mission: string | null;
  amountHt: number;
  receipt: { name: string; type: string; size: number } | null;
}

export interface ExpenseList {
  month: string;
  /** Faux quand le CRA est soumis, validé ou clôturé. */
  editable: boolean;
  expenses: Expense[];
}

export const amountHt = (e: Pick<ExpenseInput, 'amountTtc' | 'vat'>) => e.amountTtc - e.vat;

/** Les indemnités kilométriques n'ont pas de ticket : un justificatif est attendu pour tout le reste. */
export const needsReceipt = (e: Pick<Expense, 'category' | 'receipt'>) => e.category !== 'KILOMETRES' && !e.receipt;

export function expenseTotals(list: Expense[]): { ttc: number; vat: number; ht: number; rebillableHt: number; missingReceipts: number } {
  return list.reduce(
    (t, e) => ({
      ttc: t.ttc + e.amountTtc,
      vat: t.vat + e.vat,
      ht: t.ht + e.amountHt,
      rebillableHt: t.rebillableHt + (e.rebillable ? e.amountHt : 0),
      missingReceipts: t.missingReceipts + (needsReceipt(e) ? 1 : 0),
    }),
    { ttc: 0, vat: 0, ht: 0, rebillableHt: 0, missingReceipts: 0 },
  );
}

/** Problèmes d'une saisie (vides si valide). */
export function checkExpense(e: ExpenseInput, month: string): string[] {
  const errors: string[] = [];
  if (!e.date.startsWith(`${month}-`)) errors.push('La date doit être dans le mois du CRA');
  if (!e.description.trim()) errors.push('Description obligatoire');
  if (!Number.isInteger(e.amountTtc) || e.amountTtc <= 0) errors.push('Montant TTC invalide');
  if (!Number.isInteger(e.vat) || e.vat < 0 || e.vat > e.amountTtc) errors.push('TVA invalide (de 0 au montant TTC)');
  if (e.rebillable && !e.missionId) errors.push('Choisissez la mission pour refacturer la dépense');
  return errors;
}
