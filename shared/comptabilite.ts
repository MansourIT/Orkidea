/**
 * Export comptable : écritures des ventes (factures et avoirs émis), des encaissements et des notes de frais,
 * au format des fichiers d'écritures comptables (FEC, 18 colonnes, tabulation) que les outils comptables importent.
 * Ce fichier ne remplace pas le FEC légal de la société, produit par son logiciel comptable.
 * Montants en centimes.
 */
import type { ExpenseCategory } from './frais';
import type { InvoiceLine } from './factures';

export interface AccountingSettings {
  journals: { sales: string; bank: string; expenses: string };
  accounts: {
    /** Compte collectif clients (sous-comptes auxiliaires par client). */
    clients: string;
    sales: string;
    /** Frais refacturés aux clients. */
    rebilled: string;
    vatCollected: string;
    bank: string;
    vatDeductible: string;
    /** Compte des consultants (remboursement des notes de frais), sous-comptes auxiliaires par consultant. */
    consultants: string;
    expenses: Record<ExpenseCategory, string>;
  };
}

/** Plan comptable général ; à faire valider par l'expert-comptable. */
export const DEFAULT_ACCOUNTING_SETTINGS: AccountingSettings = {
  journals: { sales: 'VT', bank: 'BQ', expenses: 'NDF' },
  accounts: {
    clients: '411000',
    sales: '706000',
    rebilled: '708500',
    vatCollected: '445710',
    bank: '512000',
    vatDeductible: '445660',
    consultants: '421000',
    expenses: { TRANSPORT: '625100', KILOMETRES: '625100', REPAS: '625600', HEBERGEMENT: '625600', AUTRE: '628000' },
  },
};

export const ACCOUNT_LABELS: Record<Exclude<keyof AccountingSettings['accounts'], 'expenses'>, string> = {
  clients: 'Clients',
  sales: 'Prestations de services',
  rebilled: 'Frais refacturés',
  vatCollected: 'TVA collectée',
  bank: 'Banque',
  vatDeductible: 'TVA déductible',
  consultants: 'Consultants – notes de frais',
};

export interface AccountingInvoice {
  number: string;
  kind: 'FACTURE' | 'AVOIR';
  issueDate: string;
  paidOn: string | null;
  client: { id: string; name: string };
  totalHt: number;
  totalVat: number;
  totalTtc: number;
  lines: InvoiceLine[];
}

export interface AccountingExpenseSheet {
  /** CRA (une écriture par CRA et par mois). */
  timesheetId: string;
  month: string;
  consultant: { id: string; name: string };
  expenses: { category: ExpenseCategory; description: string; date: string; amountTtc: number; vat: number }[];
}

export interface EntryLine {
  journal: string;
  journalLabel: string;
  entryNumber: string;
  date: string;
  account: string;
  accountLabel: string;
  auxAccount: string;
  auxLabel: string;
  pieceRef: string;
  pieceDate: string;
  label: string;
  debit: number;
  credit: number;
  letter: string;
  letterDate: string;
}

export interface JournalSummary {
  code: string;
  label: string;
  entries: number;
  debit: number;
  credit: number;
}

/** Synthèse de l'export d'une période. */
export interface AccountingPreview {
  from: string;
  to: string;
  /** Nom réglementaire du fichier (SIREN + FEC + date de fin). */
  fileName: string;
  journals: JournalSummary[];
  lines: number;
  /** Points à vérifier avant l'import (n'empêchent pas le téléchargement). */
  warnings: string[];
}

const JOURNAL_LABELS = { sales: 'Ventes', bank: 'Banque', expenses: 'Notes de frais' } as const;

/** Code auxiliaire lisible et stable : nom en majuscules, sans accents ni espaces (ex. « Client Alpha » → CCLIENTALPHA). */
export function auxCode(prefix: string, name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);
  return prefix + (base || 'X');
}

/** Lettre de lettrage n° i : A…Z, AA…ZZ, AAA… */
export function letterCode(i: number): string {
  let s = '';
  let n = i + 1;
  while (n > 0) {
    n--;
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26);
  }
  return s;
}

const lastDayOfMonth = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
};

export const isRebilledLine = (l: InvoiceLine) => l.description.startsWith('Frais refacturés');

/**
 * Écritures de la période : factures et avoirs émis (journal des ventes), paiements reçus (banque, lettrés
 * avec la facture quand les deux sont dans l'export) et notes de frais des CRA soumis (une écriture par CRA,
 * datée du dernier jour du mois). Chaque écriture est équilibrée.
 */
export function accountingEntries(
  input: { invoices: AccountingInvoice[]; payments: AccountingInvoice[]; expenseSheets: AccountingExpenseSheet[] },
  s: AccountingSettings,
): EntryLine[] {
  const out: EntryLine[] = [];
  const seq: Record<string, number> = {};
  const nextNumber = (journal: string) => `${journal}${String((seq[journal] = (seq[journal] ?? 0) + 1)).padStart(5, '0')}`;
  // Montant signé : positif au débit, négatif au crédit (avoirs : sens inversé).
  const push = (base: Omit<EntryLine, 'debit' | 'credit' | 'letter' | 'letterDate'>, amount: number, letter = '', letterDate = '') => {
    if (!amount) return;
    out.push({ ...base, debit: amount > 0 ? amount : 0, credit: amount < 0 ? -amount : 0, letter, letterDate });
  };

  // Lettrage : facture et paiement présents dans le même export.
  const issued = new Set(input.invoices.map((i) => i.number));
  const letters = new Map<string, string>();
  for (const p of input.payments) if (p.paidOn && issued.has(p.number)) letters.set(p.number, letterCode(letters.size));

  const clientAux = (c: { name: string }) => auxCode('C', c.name);
  const sales = s.journals.sales;
  for (const inv of [...input.invoices].sort((a, b) => a.issueDate.localeCompare(b.issueDate) || a.number.localeCompare(b.number))) {
    const base = {
      journal: sales, journalLabel: JOURNAL_LABELS.sales, entryNumber: nextNumber(sales), date: inv.issueDate,
      pieceRef: inv.number, pieceDate: inv.issueDate, label: `${inv.kind === 'AVOIR' ? 'Avoir' : 'Facture'} ${inv.number} ${inv.client.name}`.slice(0, 100),
    };
    const rebilled = inv.lines.filter(isRebilledLine).reduce((t, l) => t + Math.round(l.quantity * l.unitPrice), 0);
    const letter = letters.get(inv.number) ?? '';
    push({ ...base, account: s.accounts.clients, accountLabel: ACCOUNT_LABELS.clients, auxAccount: clientAux(inv.client), auxLabel: inv.client.name }, inv.totalTtc, letter, letter ? inv.paidOn! : '');
    push({ ...base, account: s.accounts.sales, accountLabel: ACCOUNT_LABELS.sales, auxAccount: '', auxLabel: '' }, -(inv.totalHt - rebilled));
    push({ ...base, account: s.accounts.rebilled, accountLabel: ACCOUNT_LABELS.rebilled, auxAccount: '', auxLabel: '' }, -rebilled);
    push({ ...base, account: s.accounts.vatCollected, accountLabel: ACCOUNT_LABELS.vatCollected, auxAccount: '', auxLabel: '' }, -inv.totalVat);
  }

  const bank = s.journals.bank;
  for (const p of [...input.payments].filter((p) => p.paidOn).sort((a, b) => a.paidOn!.localeCompare(b.paidOn!) || a.number.localeCompare(b.number))) {
    const base = {
      journal: bank, journalLabel: JOURNAL_LABELS.bank, entryNumber: nextNumber(bank), date: p.paidOn!,
      pieceRef: p.number, pieceDate: p.paidOn!, label: `Règlement ${p.number} ${p.client.name}`.slice(0, 100),
    };
    const letter = letters.get(p.number) ?? '';
    push({ ...base, account: s.accounts.bank, accountLabel: ACCOUNT_LABELS.bank, auxAccount: '', auxLabel: '' }, p.totalTtc);
    push({ ...base, account: s.accounts.clients, accountLabel: ACCOUNT_LABELS.clients, auxAccount: clientAux(p.client), auxLabel: p.client.name }, -p.totalTtc, letter, letter ? p.paidOn! : '');
  }

  const ndf = s.journals.expenses;
  for (const sheet of [...input.expenseSheets].sort((a, b) => a.month.localeCompare(b.month) || a.consultant.name.localeCompare(b.consultant.name))) {
    if (!sheet.expenses.length) continue;
    const date = lastDayOfMonth(sheet.month);
    const aux = auxCode('S', sheet.consultant.name);
    const base = {
      journal: ndf, journalLabel: JOURNAL_LABELS.expenses, entryNumber: nextNumber(ndf), date,
      pieceRef: `NDF-${sheet.month}-${aux.slice(1)}`.slice(0, 40), pieceDate: date,
    };
    for (const e of sheet.expenses) {
      const label = `${e.date.split('-').reverse().join('/')} ${e.description}`.slice(0, 100);
      push({ ...base, label, account: s.accounts.expenses[e.category], accountLabel: 'Frais', auxAccount: '', auxLabel: '' }, e.amountTtc - e.vat);
      push({ ...base, label, account: s.accounts.vatDeductible, accountLabel: ACCOUNT_LABELS.vatDeductible, auxAccount: '', auxLabel: '' }, e.vat);
    }
    const total = sheet.expenses.reduce((t, e) => t + e.amountTtc, 0);
    push({ ...base, label: `Notes de frais ${sheet.month} ${sheet.consultant.name}`.slice(0, 100), account: s.accounts.consultants, accountLabel: ACCOUNT_LABELS.consultants, auxAccount: aux, auxLabel: sheet.consultant.name }, -total);
  }
  return out;
}

export function journalSummaries(lines: EntryLine[]): JournalSummary[] {
  const map = new Map<string, JournalSummary>();
  const numbers = new Map<string, Set<string>>();
  for (const l of lines) {
    const j = map.get(l.journal) ?? { code: l.journal, label: l.journalLabel, entries: 0, debit: 0, credit: 0 };
    const n = numbers.get(l.journal) ?? new Set<string>();
    n.add(l.entryNumber);
    numbers.set(l.journal, n);
    map.set(l.journal, { ...j, entries: n.size, debit: j.debit + l.debit, credit: j.credit + l.credit });
  }
  return [...map.values()];
}

/** Écritures déséquilibrées (numéros) : vide si tout est correct. */
export function unbalancedEntries(lines: EntryLine[]): string[] {
  const sums = new Map<string, number>();
  for (const l of lines) sums.set(l.entryNumber, (sums.get(l.entryNumber) ?? 0) + l.debit - l.credit);
  return [...sums].filter(([, v]) => v !== 0).map(([k]) => k);
}

/** Deux clients ou consultants distincts qui auraient le même code auxiliaire. */
export function auxCollisions(names: { id: string; name: string; prefix: string }[]): string[] {
  const seen = new Map<string, { id: string; name: string }>();
  const out: string[] = [];
  for (const n of names) {
    const code = auxCode(n.prefix, n.name);
    const other = seen.get(code);
    if (other && other.id !== n.id) out.push(`${other.name} et ${n.name} ont le même code auxiliaire ${code}`);
    else seen.set(code, n);
  }
  return out;
}

const FEC_COLUMNS = [
  'JournalCode', 'JournalLib', 'EcritureNum', 'EcritureDate', 'CompteNum', 'CompteLib', 'CompAuxNum', 'CompAuxLib', 'PieceRef',
  'PieceDate', 'EcritureLib', 'Debit', 'Credit', 'EcritureLet', 'DateLet', 'ValidDate', 'Montantdevise', 'Idevise',
];

const fecDate = (iso: string) => iso.replaceAll('-', '');
const fecAmount = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');
const fecText = (s: string) => s.replace(/[\t\r\n|]+/g, ' ').trim();

/** Fichier d'écritures au format FEC : 18 colonnes séparées par des tabulations, montants à virgule, dates AAAAMMJJ. */
export function fecFile(lines: EntryLine[], validDate: string): string {
  const rows = lines.map((l) =>
    [
      l.journal, l.journalLabel, l.entryNumber, fecDate(l.date), l.account, l.accountLabel, l.auxAccount, l.auxLabel, l.pieceRef,
      fecDate(l.pieceDate), l.label, fecAmount(l.debit), fecAmount(l.credit), l.letter, l.letterDate ? fecDate(l.letterDate) : '',
      fecDate(validDate), '', '',
    ]
      .map((v) => fecText(String(v)))
      .join('\t'),
  );
  return [FEC_COLUMNS.join('\t'), ...rows].join('\r\n') + '\r\n';
}

/** Nom réglementaire : SIREN + « FEC » + date de clôture (AAAAMMJJ). */
export function fecFileName(siret: string, to: string): string {
  const siren = siret.replace(/\D/g, '').slice(0, 9);
  return `${siren.length === 9 ? siren : 'ORKIDEA'}FEC${fecDate(to)}.txt`;
}
