/** Synthèse du portefeuille pour le comité : données partagées par l'écran et le PDF. */
import type { ProjectRequest, RequestEvent } from './arbitrage';
import type { ProjectAlert, ProjectKind, ProjectStatus, ProjectWeather } from './projets';

export interface CommitteeProject {
  id: string;
  name: string;
  client: string | null;
  lead: string | null;
  kind: ProjectKind;
  status: ProjectStatus;
  weather: ProjectWeather;
  progress: number;
  endDate: string;
  budget: number;
  real: number;
  landing: number;
  consumedPct: number;
  alerts: ProjectAlert[];
}

export interface CommitteeMilestone {
  projectId: string;
  project: string;
  label: string;
  date: string;
  /** Date passée sans que le jalon soit atteint. */
  late: boolean;
}

export interface CommitteeReport {
  date: string;
  /** Période couverte par les décisions et les jalons (jours). */
  days: number;
  totals: { projects: number; budget: number; real: number; landing: number };
  weather: Record<ProjectWeather, number>;
  /** Projets non clos, les plus à risque d'abord (alertes, météo, dépassement). */
  projects: CommitteeProject[];
  milestones: CommitteeMilestone[];
  requests: ProjectRequest[];
  decisions: RequestEvent[];
}

const WEATHER_RANK: Record<ProjectWeather, number> = { ORAGE: 0, NUAGES: 1, SOLEIL: 2 };

/** Tri « à risque d'abord » : nombre d'alertes, météo, dépassement relatif. */
export function riskOrder(a: CommitteeProject, b: CommitteeProject): number {
  const over = (p: CommitteeProject) => (p.budget > 0 ? (p.landing - p.budget) / p.budget : 0);
  return b.alerts.length - a.alerts.length || WEATHER_RANK[a.weather] - WEATHER_RANK[b.weather] || over(b) - over(a) || a.name.localeCompare(b.name);
}
