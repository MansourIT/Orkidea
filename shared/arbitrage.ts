/**
 * Pilotage et arbitrage : demandes de projets, score de priorité, matrice valeur / risque.
 * Partagé par l'API et le front.
 */
import type { ProjectKind } from './projets';

export type RequestStatus = 'NOUVELLE' | 'A_L_ETUDE' | 'ACCEPTEE' | 'REFUSEE';
export const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = { NOUVELLE: 'Nouvelle', A_L_ETUDE: 'À l’étude', ACCEPTEE: 'Acceptée', REFUSEE: 'Refusée' };

export const SCALE_LABELS = { value: ['Très faible', 'Faible', 'Moyenne', 'Forte', 'Très forte'], risk: ['Très faible', 'Faible', 'Moyen', 'Élevé', 'Très élevé'] };

export interface ProjectRequestInput {
  title: string;
  clientId: string | null;
  requester: string | null;
  description: string | null;
  kind: ProjectKind;
  estimatedBudget: number;
  wishedStart: string | null;
  value: number;
  urgency: number;
  risk: number;
}

export interface ProjectRequest extends ProjectRequestInput {
  id: string;
  client: string | null;
  status: RequestStatus;
  decisionNote: string | null;
  projectId: string | null;
  createdAt: string;
  decidedAt: string | null;
  score: number;
}

/**
 * Score de priorité sur 100 : valeur (50 %), urgence (30 %), faible risque (20 %).
 * Valeur 5, urgence 5, risque 1 → 100 ; valeur 1, urgence 1, risque 5 → 0.
 */
export function priorityScore(value: number, urgency: number, risk: number): number {
  const n = (x: number) => (Math.min(5, Math.max(1, x)) - 1) / 4;
  return Math.round(100 * (0.5 * n(value) + 0.3 * n(urgency) + 0.2 * (1 - n(risk))));
}

export type Quadrant = 'PRIORITAIRE' | 'A_SECURISER' | 'GAINS_RAPIDES' | 'A_QUESTIONNER';
export const QUADRANT_LABELS: Record<Quadrant, string> = {
  PRIORITAIRE: 'À lancer : forte valeur, risque maîtrisé',
  A_SECURISER: 'À sécuriser : forte valeur, risque élevé',
  GAINS_RAPIDES: 'Gains rapides : valeur modeste, risque faible',
  A_QUESTIONNER: 'À questionner : valeur modeste, risque élevé',
};

/** Quadrant de la matrice : valeur ≥ 3 = forte, risque ≥ 4 = élevé. */
export function quadrant(value: number, risk: number): Quadrant {
  const high = value >= 3;
  const risky = risk >= 4;
  if (high) return risky ? 'A_SECURISER' : 'PRIORITAIRE';
  return risky ? 'A_QUESTIONNER' : 'GAINS_RAPIDES';
}

export const isScale = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 5;

export type RequestAction = 'CREATION' | 'MODIFICATION' | 'ETUDE' | 'REFUS' | 'REOUVERTURE' | 'ACCEPTATION' | 'SUPPRESSION';
export const REQUEST_ACTION_LABELS: Record<RequestAction, string> = {
  CREATION: 'Demande créée',
  MODIFICATION: 'Demande modifiée',
  ETUDE: 'Mise à l’étude',
  REFUS: 'Refusée',
  REOUVERTURE: 'Rouverte',
  ACCEPTATION: 'Acceptée, projet créé',
  SUPPRESSION: 'Demande supprimée',
};

export interface RequestEvent {
  id: string;
  requestId: string;
  requestTitle: string;
  action: RequestAction;
  note: string | null;
  projectId: string | null;
  actor: string | null;
  createdAt: string;
}
