/**
 * Feuille de route : géométrie de la frise (positions en % d'une fenêtre de mois),
 * décalage des dates et contrôle des dépendances. Partagé par l'API et le front.
 */
import type { ProjectKind, ProjectStatus, ProjectWeather } from './projets';

export interface RoadmapMilestone {
  id: string;
  label: string;
  date: string;
  done: boolean;
}

export interface RoadmapProject {
  id: string;
  name: string;
  client: string | null;
  lead: string | null;
  kind: ProjectKind;
  status: ProjectStatus;
  weather: ProjectWeather;
  progress: number;
  startDate: string;
  endDate: string;
  milestones: RoadmapMilestone[];
  /** Projets dont celui-ci dépend (prédécesseurs). */
  dependsOn: string[];
}

const DAY = 86_400_000;
const utc = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const addDays = (date: string, n: number) => iso(utc(date) + n * DAY);
export const daysBetween = (a: string, b: string) => Math.round((utc(b) - utc(a)) / DAY);

/** Fenêtre affichée : du 1er du mois `from` au dernier jour du mois `from + months - 1`. */
export interface TimelineWindow {
  start: string;
  end: string;
  days: number;
  months: { month: string; left: number; width: number }[];
}

export function timelineWindow(from: string, months: number): TimelineWindow {
  const start = `${from}-01`;
  let [y, m] = from.split('-').map(Number);
  m += months;
  while (m > 12) { m -= 12; y++; }
  const after = `${y}-${String(m).padStart(2, '0')}-01`;
  const days = daysBetween(start, after);
  const list: TimelineWindow['months'] = [];
  let cur = start;
  for (let i = 0; i < months; i++) {
    const next = addDays(`${cur.slice(0, 7)}-28`, 4).slice(0, 7) + '-01';
    list.push({ month: cur.slice(0, 7), left: (daysBetween(start, cur) / days) * 100, width: (daysBetween(cur, next) / days) * 100 });
    cur = next;
  }
  return { start, end: addDays(after, -1), days, months: list };
}

/** Position d'une date en % de la fenêtre (peut sortir de [0, 100]). */
export const datePos = (w: TimelineWindow, date: string) => (daysBetween(w.start, date) / w.days) * 100;

/** Barre d'un projet, coupée aux bords de la fenêtre ; null si hors fenêtre. */
export function barGeometry(w: TimelineWindow, start: string, end: string): { left: number; width: number; clipStart: boolean; clipEnd: boolean } | null {
  if (end < w.start || start > w.end) return null;
  const l = Math.max(0, datePos(w, start));
  const r = Math.min(100, datePos(w, addDays(end, 1)));
  return { left: l, width: Math.max(r - l, 0.4), clipStart: start < w.start, clipEnd: end > w.end };
}

/** Décale un projet (`move`) ou change sa fin (`resize`) de `days` jours ; la fin ne passe jamais avant le début. */
export function shiftDates(start: string, end: string, days: number, mode: 'move' | 'resize'): { startDate: string; endDate: string } {
  if (mode === 'move') return { startDate: addDays(start, days), endDate: addDays(end, days) };
  const newEnd = addDays(end, days);
  return { startDate: start, endDate: newEnd < start ? start : newEnd };
}

/** Conflits : un projet qui démarre avant la fin d'un de ses prédécesseurs. */
export function dependencyConflicts(projects: Pick<RoadmapProject, 'id' | 'name' | 'startDate' | 'endDate' | 'dependsOn'>[]): Map<string, string[]> {
  const byId = new Map(projects.map((p) => [p.id, p]));
  const out = new Map<string, string[]>();
  for (const p of projects) {
    const bad = p.dependsOn
      .map((id) => byId.get(id))
      .filter((d): d is NonNullable<typeof d> => !!d && p.startDate <= d.endDate)
      .map((d) => d.name);
    if (bad.length) out.set(p.id, bad);
  }
  return out;
}

/** Vrai si ajouter « `id` dépend de `dependsOn` » créerait un cycle. */
export function createsCycle(edges: { projectId: string; dependsOnId: string }[], id: string, dependsOn: string): boolean {
  if (id === dependsOn) return true;
  const next = new Map<string, string[]>();
  for (const e of edges) next.set(e.projectId, [...(next.get(e.projectId) ?? []), e.dependsOnId]);
  const seen = new Set<string>();
  const stack = [dependsOn];
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === id) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    stack.push(...(next.get(cur) ?? []));
  }
  return false;
}
