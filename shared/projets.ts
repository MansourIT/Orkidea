/**
 * Gestion de projets : types et calculs du budget, partagés par l'API et le front.
 * Montants en centimes. Le réel « Prestations internes » vient des CRA validés (jours × TJM).
 */

export type ProjectKind = 'BUILD' | 'RUN';
export type ProjectStatus = 'CADRAGE' | 'EN_COURS' | 'SUSPENDU' | 'CLOS';
export type ProjectWeather = 'SOLEIL' | 'NUAGES' | 'ORAGE';
export type BudgetCategory = 'INTERNE' | 'SOUS_TRAITANCE' | 'LICENCES' | 'MATERIEL' | 'FRAIS' | 'AUTRE';

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = { CADRAGE: 'Cadrage', EN_COURS: 'En cours', SUSPENDU: 'Suspendu', CLOS: 'Clos' };
export const PROJECT_KIND_LABELS: Record<ProjectKind, string> = { BUILD: 'Build', RUN: 'Run' };
export const WEATHER_LABELS: Record<ProjectWeather, string> = { SOLEIL: 'Ensoleillé', NUAGES: 'Nuageux', ORAGE: 'Orageux' };
export const CATEGORY_LABELS: Record<BudgetCategory, string> = {
  INTERNE: 'Prestations internes',
  SOUS_TRAITANCE: 'Sous-traitance',
  LICENCES: 'Licences et cloud',
  MATERIEL: 'Matériel',
  FRAIS: 'Frais',
  AUTRE: 'Autre',
};

/** Écart (en points) entre consommation du budget et avancement au-delà duquel le projet est signalé. */
export const DRIFT_POINTS = 20;

export interface ProjectInput {
  name: string;
  clientId: string | null;
  leadId: string | null;
  kind: ProjectKind;
  status: ProjectStatus;
  weather: ProjectWeather;
  progress: number;
  startDate: string;
  endDate: string;
  description: string | null;
  /** Valeur pour le client ou l'entreprise, de 1 à 5 (null : non évaluée). */
  value: number | null;
  /** Risque de 1 à 5 (null : non évalué). */
  risk: number | null;
}

export interface Project extends ProjectInput {
  id: string;
  client: string | null;
  lead: string | null;
  updatedAt: string;
}

export interface BudgetTotals {
  budget: number;
  committed: number;
  real: number;
  remaining: number;
  landing: number;
}

export interface ProjectAlert {
  kind: 'DERIVE' | 'DEPASSEMENT' | 'TJM_MANQUANT' | 'HORS_BUDGET';
  message: string;
}

export interface ProjectSummary extends Project {
  totals: BudgetTotals;
  /** Part du budget consommée, en % (0 si pas de budget). */
  consumedPct: number;
  alerts: ProjectAlert[];
}

export interface BudgetLineInput {
  category: BudgetCategory;
  label: string;
  budget: number;
  committed: number;
  remaining: number | null;
}

export interface BudgetLine extends BudgetLineInput {
  id: string;
}

export interface ProjectCost {
  id: string;
  lineId: string;
  date: string;
  label: string;
  reference: string | null;
  amount: number;
}

/** Réel interne agrégé : un consultant sur une mission, un mois. */
export interface InternalRealRow {
  missionId: string;
  mission: string;
  consultant: string;
  month: string;
  days: number;
  /** TJM de la mission en euros (null : non renseigné, le montant est alors 0). */
  tjm: number | null;
}

export interface LineView extends BudgetLine {
  real: number;
  landing: number;
  gap: number;
  /** Détail du réel : consultants (prestations internes) ou dépenses saisies. */
  sources: { label: string; basis: string; amount: number }[];
  /** Ligne ajoutée par le calcul (réel interne sans ligne budgétaire « Prestations internes »). */
  synthetic: boolean;
}

export interface CurvePoint {
  month: string;
  planned: number;
  real: number | null;
  forecast: number | null;
}

export interface ProjectDetail extends ProjectSummary {
  missions: { id: string; label: string; consultant: string; tjm: number | null }[];
  lines: LineView[];
  costs: ProjectCost[];
  curve: CurvePoint[];
  milestones: { id: string; label: string; date: string; done: boolean }[];
  /** Prédécesseurs : ce projet ne devrait pas démarrer avant leur fin. */
  dependsOn: { id: string; name: string; endDate: string }[];
}

export const internalAmount = (r: Pick<InternalRealRow, 'days' | 'tjm'>) => Math.round(r.days * (r.tjm ?? 0) * 100);
const fmtDays = (d: number) => `${String(d).replace('.', ',')} j`;
const fmtEur = (cents: number) => `${(cents / 100).toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} €`;

/**
 * Lignes budgétaires avec leur réel et leur atterrissage.
 * Le réel interne va sur la première ligne « Prestations internes » ; à défaut, une ligne hors budget est ajoutée.
 */
export function budgetLines(lines: BudgetLine[], internal: InternalRealRow[], costs: ProjectCost[]): LineView[] {
  const byConsultant = new Map<string, { label: string; days: number; tjm: number | null; amount: number }>();
  for (const r of internal) {
    const key = `${r.consultant}|${r.missionId}`;
    const cur = byConsultant.get(key) ?? { label: `${r.consultant} · ${r.mission}`, days: 0, tjm: r.tjm, amount: 0 };
    cur.days += r.days;
    cur.amount += internalAmount(r);
    byConsultant.set(key, cur);
  }
  const internalSources = [...byConsultant.values()].map((c) => ({
    label: c.label,
    basis: c.tjm == null ? `${fmtDays(c.days)} · TJM manquant` : `${fmtDays(c.days)} × ${fmtEur(c.tjm * 100)}`,
    amount: c.amount,
  }));
  const internalTotal = internalSources.reduce((n, s) => n + s.amount, 0);

  const firstInternal = lines.find((l) => l.category === 'INTERNE')?.id;
  const views: LineView[] = lines.map((l) => {
    const own = costs.filter((c) => c.lineId === l.id);
    const sources = own.map((c) => ({ label: c.label, basis: c.reference ? `${c.date.split('-').reverse().join('/')} · ${c.reference}` : c.date.split('-').reverse().join('/'), amount: c.amount }));
    const isInternal = l.id === firstInternal;
    const real = own.reduce((n, c) => n + c.amount, 0) + (isInternal ? internalTotal : 0);
    const landing = real + (l.remaining ?? Math.max(0, l.budget - real));
    return { ...l, real, landing, gap: landing - l.budget, sources: isInternal ? [...internalSources, ...sources] : sources, synthetic: false };
  });
  if (!firstInternal && internalTotal > 0) {
    views.unshift({
      id: 'interne-hors-budget', category: 'INTERNE', label: 'Prestations internes (hors budget)', budget: 0, committed: 0, remaining: null,
      real: internalTotal, landing: internalTotal, gap: internalTotal, sources: internalSources, synthetic: true,
    });
  }
  return views;
}

export function totals(lines: LineView[]): BudgetTotals {
  const t = { budget: 0, committed: 0, real: 0, remaining: 0, landing: 0 };
  for (const l of lines) {
    t.budget += l.budget;
    t.committed += l.committed;
    t.real += l.real;
    t.landing += l.landing;
  }
  t.remaining = t.landing - t.real;
  return t;
}

export const consumedPct = (t: BudgetTotals) => (t.budget > 0 ? Math.round((t.real / t.budget) * 100) : 0);

export function projectAlerts(t: BudgetTotals, progress: number, status: ProjectStatus, opts: { missingTjm?: boolean; offBudget?: boolean } = {}): ProjectAlert[] {
  const alerts: ProjectAlert[] = [];
  const pct = consumedPct(t);
  if (status !== 'CLOS' && t.budget > 0 && pct - progress >= DRIFT_POINTS) {
    alerts.push({ kind: 'DERIVE', message: `${pct} % du budget consommé pour ${progress} % d’avancement.` });
  }
  if (t.landing > t.budget && t.budget > 0) {
    const over = t.landing - t.budget;
    alerts.push({ kind: 'DEPASSEMENT', message: `Atterrissage ${fmtEur(t.landing)}, soit +${fmtEur(over)} (+${Math.round((over / t.budget) * 100)} %).` });
  }
  if (opts.offBudget) alerts.push({ kind: 'HORS_BUDGET', message: 'Des CRA alimentent le projet sans ligne « Prestations internes » au budget.' });
  if (opts.missingTjm) alerts.push({ kind: 'TJM_MANQUANT', message: 'Une mission rattachée n’a pas de TJM : son réel compte pour 0 €.' });
  return alerts;
}

/** Mois YYYY-MM de `from` à `to` inclus. */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.slice(0, 7).split('-').map(Number);
  const end = to.slice(0, 7);
  for (let i = 0; i < 240; i++) {
    const cur = `${y}-${String(m).padStart(2, '0')}`;
    out.push(cur);
    if (cur >= end) break;
    m++;
    if (m > 12) { m = 1; y++; }
  }
  return out;
}

/**
 * Courbe cumulée : prévu linéaire sur la durée du projet, réel jusqu'au mois courant,
 * atterrissage linéaire du réel actuel jusqu'à la fin.
 */
export function budgetCurve(start: string, end: string, today: string, budget: number, realByMonth: Map<string, number>, landing: number): CurvePoint[] {
  const months = monthsBetween(start, end > today ? end : today);
  const projectMonths = monthsBetween(start, end).length;
  const now = today.slice(0, 7);
  const nowIdx = months.indexOf(now);
  let cum = 0;
  const realCum = months.map((mo) => (cum += realByMonth.get(mo) ?? 0));
  const realNow = nowIdx >= 0 ? realCum[nowIdx] : cum;
  const lastIdx = Math.min(months.length, projectMonths) - 1;
  return months.map((month, i) => {
    const planned = Math.round((budget * Math.min(i + 1, projectMonths)) / projectMonths);
    const real = nowIdx < 0 ? (month <= now ? realCum[i] : null) : i <= nowIdx ? realCum[i] : null;
    let forecast: number | null = null;
    if (nowIdx >= 0 && i >= nowIdx && i <= Math.max(lastIdx, nowIdx)) {
      const span = Math.max(1, lastIdx - nowIdx);
      forecast = i >= lastIdx ? landing : Math.round(realNow + ((landing - realNow) * (i - nowIdx)) / span);
    }
    return { month, planned, real, forecast };
  });
}
