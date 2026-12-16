// Suivi de mission (dossier et liste « À faire ») : état calculé depuis les données, jamais saisi à la main.
import type { InvoiceStatus } from './factures';
import type { ContractStatus, SignatureRequestView, TimesheetStatus } from './types';

export type MissionStepId = 'mission' | 'contrat' | 'acces' | 'cra' | 'facture' | 'transmission';

/** FAIT : terminé ; EN_COURS : en attente d'un tiers ; A_FAIRE : action de l'administration ; A_VENIR : pas encore d'actualité. */
export type MissionStepState = 'FAIT' | 'EN_COURS' | 'A_FAIRE' | 'A_VENIR';

export interface MissionStep {
  id: MissionStepId;
  label: string;
  state: MissionStepState;
  /** Phrase courte affichée sous l'étape (« signé le 31/10/2026 », « à générer »…). */
  detail: string;
}

export interface DossierContract {
  id: string;
  number: string | null;
  status: ContractStatus;
  template: string;
  issuedAt: string | null;
  sentAt: string | null;
  signedOn: string | null;
  signature: SignatureRequestView | null;
}

export interface DossierAccess {
  email: string;
  invitedAt: string | null;
  lastLoginAt: string | null;
  /** Invitation programmée : envoyée au dépôt du contrat signé. */
  inviteOnSignature: boolean;
}

export interface DossierTimesheet {
  month: string;
  /** null : pas encore commencé par le consultant. */
  status: TimesheetStatus | null;
  /** Jours saisis sur les activités de cette mission. */
  days: number;
}

export interface DossierInvoice {
  id: string;
  number: string | null;
  month: string;
  status: InvoiceStatus;
  totalHt: number;
  dueDate: string | null;
  paidOn: string | null;
}

export interface DossierEvent {
  at: string;
  text: string;
}

/** Dossier de mission (GET /api/admin/mission-workflow/missions/:id). */
export interface MissionDossier {
  mission: {
    id: string;
    label: string;
    client: string;
    clientId: string;
    consultant: string;
    consultantId: string;
    startDate: string;
    endDate: string | null;
    tjm: number | null;
    active: boolean;
    clientValidation: boolean;
    validatorName: string | null;
  };
  steps: MissionStep[];
  /** Mois de référence des étapes CRA et facture (dernier mois échu de la mission, sinon le mois en cours). */
  referenceMonth: string | null;
  /** Prochaine action proposée à l'administration, s'il y en a une. */
  next: TodoItem | null;
  /** Mois dont le CRA est validé et pas encore facturé (facture générable en un clic), sinon null. */
  billableMonth: string | null;
  contract: DossierContract | null;
  access: DossierAccess;
  timesheets: DossierTimesheet[];
  invoices: DossierInvoice[];
  journal: DossierEvent[];
}

export type TodoKind =
  | 'BROUILLON_MISSION'
  | 'CONTRAT_A_GENERER'
  | 'CONTRAT_A_EMETTRE'
  | 'CONTRAT_A_ENVOYER'
  | 'CONTRAT_NON_SIGNE'
  | 'ACCES_A_ENVOYER'
  | 'INVITATION_NON_UTILISEE'
  | 'FACTURE_A_GENERER'
  | 'FACTURE_EN_RETARD';

/** haute : bloque l'encaissement ou relance due ; moyenne : étape à faire ; info : à surveiller. */
export type TodoSeverity = 'haute' | 'moyenne' | 'info';

export interface TodoItem {
  kind: TodoKind;
  severity: TodoSeverity;
  title: string;
  detail: string;
  missionId: string | null;
  /** Lien de l'action (route du front, avec ses paramètres). */
  link: { path: string; query?: Record<string, string> };
  actionLabel: string;
}

export const TODO_SEVERITY_ORDER: Record<TodoSeverity, number> = { haute: 0, moyenne: 1, info: 2 };

/** Contrat non signé depuis plus de ce nombre de jours : relance à faire. */
export const SIGNATURE_REMINDER_DAYS = 7;
/** Invitation sans connexion depuis plus de ce nombre de jours : à surveiller. */
export const INVITATION_REMINDER_DAYS = 3;
