/**
 * Plan de charge : capacité (jours ouvrés − absences), charge prévue, réel des CRA, taux d'occupation.
 * Partagé par l'API et le front.
 */

export type LoadLevel = 'LIBRE' | 'PARTIEL' | 'PLEIN' | 'SURCHARGE';

/** Seuils d'occupation : < 50 % libre, < 90 % partiel, ≤ 100 % plein, au-delà surcharge. */
export function loadLevel(planned: number, capacity: number): LoadLevel {
  if (capacity <= 0) return planned > 0 ? 'SURCHARGE' : 'LIBRE';
  const r = planned / capacity;
  if (r > 1) return 'SURCHARGE';
  if (r >= 0.9) return 'PLEIN';
  if (r >= 0.5) return 'PARTIEL';
  return 'LIBRE';
}

export const LOAD_LABELS: Record<LoadLevel, string> = { LIBRE: 'Disponible', PARTIEL: 'Partiellement occupé', PLEIN: 'Plein', SURCHARGE: 'Surchargé' };

/** Jours par mois (YYYY-MM → jours). */
export type MonthDays = Record<string, number>;

export interface CapacityRow {
  projectId: string;
  project: string;
  status: string;
  planned: MonthDays;
  /** Jours réels des CRA (soumis, validés ou clôturés) sur les missions du projet. */
  real: MonthDays;
}

export interface CapacityConsultant {
  id: string;
  name: string;
  /** Absences saisies dans les CRA (même en brouillon : congés posés à l'avance). */
  absences: MonthDays;
  /** Jours réels sur des missions hors projet. */
  otherReal: MonthDays;
  rows: CapacityRow[];
}

export interface CapacityView {
  months: { month: string; workingDays: number }[];
  consultants: CapacityConsultant[];
  /** Projets pouvant recevoir une affectation (non clos). */
  projects: { id: string; name: string }[];
}

export const sumMonth = (rows: { planned: MonthDays }[], month: string) => rows.reduce((n, r) => n + (r.planned[month] ?? 0), 0);

/** Cellule de la grille pour un consultant et un mois. */
export function capacityCell(c: CapacityConsultant, month: string, workingDays: number) {
  const capacity = Math.max(0, workingDays - (c.absences[month] ?? 0));
  const planned = sumMonth(c.rows, month);
  const real = c.rows.reduce((n, r) => n + (r.real[month] ?? 0), 0) + (c.otherReal[month] ?? 0);
  return { capacity, planned, real, level: loadLevel(planned, capacity), pct: capacity > 0 ? Math.round((planned / capacity) * 100) : planned > 0 ? 999 : 0 };
}

/** Jours saisis valides : 0 (supprime) à 31, par demi-journée. */
export const isValidDays = (d: number) => Number.isFinite(d) && d >= 0 && d <= 31 && Math.round(d * 2) === d * 2;
