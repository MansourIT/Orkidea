/**
 * Relances automatiques (sans IA) : réglages, calendrier des envois et types partagés.
 * Les cadences « jours » des CRA et des valideurs sont en jours ouvrés ; celles des factures en jours calendaires.
 */
import { workingDates, holidayAt, type HolidayRegion } from './holidays';

export type ReminderKind = 'FIN_DE_MOIS' | 'CRA_EN_RETARD' | 'CRA_REJETE' | 'VALIDATION' | 'FACTURE_IMPAYEE';

export const REMINDER_KIND_LABELS: Record<ReminderKind, string> = {
  FIN_DE_MOIS: 'Rappel de fin de mois',
  CRA_EN_RETARD: 'CRA en retard',
  CRA_REJETE: 'CRA rejeté à corriger',
  VALIDATION: 'Validation client en attente',
  FACTURE_IMPAYEE: 'Facture impayée',
};

export interface ReminderSettings {
  /** Interrupteur général : désactivé, aucune relance ne part (aperçu toujours disponible). */
  enabled: boolean;
  consultants: { monthEnd: boolean; overdue: boolean; rejected: boolean; everyDays: number; max: number };
  validators: { enabled: boolean; afterDays: number; everyDays: number; max: number };
  invoices: { enabled: boolean; afterDueDays: number; everyDays: number; max: number };
  /** Copie à l'administration quand une série atteint son dernier envoi. */
  copyAdmin: boolean;
}

/** Désactivées par défaut : l'administrateur les active après avoir vérifié l'aperçu. */
export const DEFAULT_REMINDER_SETTINGS: ReminderSettings = {
  enabled: false,
  consultants: { monthEnd: true, overdue: true, rejected: true, everyDays: 2, max: 3 },
  validators: { enabled: true, afterDays: 2, everyDays: 3, max: 3 },
  invoices: { enabled: true, afterDueDays: 1, everyDays: 7, max: 3 },
  copyAdmin: true,
};

/** Relance prévue (aperçu) ou envoyée (journal). */
export interface PlannedReminder {
  series: string;
  rank: number;
  max: number;
  kind: ReminderKind;
  to: string;
  label: string;
  refId: string | null;
}

export interface SentReminder extends PlannedReminder {
  sentAt: string;
}

export interface ReminderPreview {
  today: string;
  workingDay: boolean;
  enabled: boolean;
  planned: PlannedReminder[];
  /** Points bloquants : factures échues sans email de facturation, etc. */
  warnings: string[];
}

export interface ReminderRun {
  sent: PlannedReminder[];
  failed: { reminder: PlannedReminder; error: string }[];
  skipped: string | null;
}

// ---------------------------------------------------------------- Calendrier

export const isWorkingDay = (date: string, region: HolidayRegion) => {
  const dow = new Date(`${date}T12:00:00Z`).getUTCDay();
  return dow !== 0 && dow !== 6 && !holidayAt(date, region);
};

/** Jours ouvrés strictement après `from`, jusqu'à `to` inclus. */
export function workingDaysBetween(from: string, to: string, region: HolidayRegion): number {
  if (to <= from) return 0;
  let n = 0;
  const d = new Date(`${from}T12:00:00Z`);
  for (let i = 0; i < 400; i++) {
    d.setUTCDate(d.getUTCDate() + 1);
    const iso = d.toISOString().slice(0, 10);
    if (iso > to) break;
    if (isWorkingDay(iso, region)) n++;
  }
  return n;
}

/** N-ième jour ouvré après `from` (exclu). */
export function addWorkingDays(from: string, n: number, region: HolidayRegion): string {
  const d = new Date(`${from}T12:00:00Z`);
  let left = n;
  for (let i = 0; i < 400 && left > 0; i++) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (isWorkingDay(d.toISOString().slice(0, 10), region)) left--;
  }
  return d.toISOString().slice(0, 10);
}

const calendarDays = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

/** Veille du dernier jour ouvré du mois (rappel de fin de mois). */
export function monthEndReminderDate(month: string, region: HolidayRegion): string | null {
  const days = workingDates(month, region);
  return days.length >= 2 ? days[days.length - 2] : (days[0] ?? null);
}

/**
 * Rang de la relance due aujourd'hui pour une série, ou null.
 * Première relance à partir de `start` ; les suivantes après `every` jours (ouvrés ou calendaires) depuis la dernière.
 */
export function dueRank(
  today: string,
  start: string,
  sent: { count: number; last: string | null },
  every: number,
  max: number,
  unit: 'working' | 'calendar',
  region: HolidayRegion,
): number | null {
  if (sent.count >= max || today < start) return null;
  if (sent.count === 0 || !sent.last) return 1;
  const elapsed = unit === 'working' ? workingDaysBetween(sent.last, today, region) : calendarDays(sent.last, today);
  return elapsed >= every ? sent.count + 1 : null;
}
