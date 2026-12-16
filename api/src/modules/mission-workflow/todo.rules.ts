import { frDate, monthName } from '../../../../shared/dates';
import { INVITATION_REMINDER_DAYS, SIGNATURE_REMINDER_DAYS, TODO_SEVERITY_ORDER, type TodoItem } from '../../../../shared/suivi';
import type { ContractStatus } from '../../../../shared/types';

/**
 * Règles de la liste « À faire », en fonctions pures : les mêmes pour le dossier d'une mission (prochaine action)
 * et pour la liste de toutes les missions. Les faits sont lus en base par les services.
 */

export interface MissionFacts {
  mission: { id: string; label: string; client: string; consultant: string; active: boolean };
  /** Dernier contrat non annulé de la mission. */
  contract: { id: string; number: string | null; status: ContractStatus; sentAt: string | null } | null;
  access: { invitedAt: string | null; lastLoginAt: string | null; inviteOnSignature: boolean };
  /** Mois dont le CRA est validé mais pas encore facturé (mois précédent), sinon null. */
  billableMonth: string | null;
  overdueInvoices: Array<{ id: string; number: string | null; dueDate: string }>;
}

const DAY = 86_400_000;
const daysSince = (iso: string, now: Date) => Math.floor((now.getTime() - new Date(iso).getTime()) / DAY);

const dossier = (id: string) => ({ path: `/admin/missions/${id}` });

export function todosFor(f: MissionFacts, now: Date): TodoItem[] {
  const m = f.mission;
  if (!m.active) return [];
  const about = `${m.client} · ${m.label} · ${m.consultant}`;
  const out: TodoItem[] = [];
  const base = { missionId: m.id, detail: about };

  // Contrat
  const k = f.contract;
  if (!k) {
    out.push({ ...base, kind: 'CONTRAT_A_GENERER', severity: 'moyenne', title: 'Contrat à générer', link: dossier(m.id), actionLabel: 'Générer' });
  } else if (k.status === 'BROUILLON') {
    out.push({ ...base, kind: 'CONTRAT_A_EMETTRE', severity: 'moyenne', title: 'Contrat en brouillon à émettre', link: { path: `/admin/contrats/${k.id}` }, actionLabel: 'Relire et émettre' });
  } else if (k.status === 'EMIS') {
    out.push({ ...base, kind: 'CONTRAT_A_ENVOYER', severity: 'moyenne', title: `Contrat ${k.number} à envoyer au client`, link: { path: `/admin/contrats/${k.id}` }, actionLabel: 'Envoyer' });
  } else if (k.status === 'ENVOYE' && k.sentAt && daysSince(k.sentAt, now) >= SIGNATURE_REMINDER_DAYS) {
    const n = daysSince(k.sentAt, now);
    out.push({ ...base, kind: 'CONTRAT_NON_SIGNE', severity: 'haute', title: `Contrat ${k.number} non signé depuis ${n} jours`, link: { path: `/admin/contrats/${k.id}` }, actionLabel: 'Relancer' });
  }

  // Accès du consultant
  const a = f.access;
  if (!a.lastLoginAt) {
    if (!a.invitedAt && !a.inviteOnSignature) {
      out.push({ ...base, kind: 'ACCES_A_ENVOYER', severity: 'moyenne', title: `Accès de ${m.consultant} à envoyer`, link: dossier(m.id), actionLabel: 'Inviter' });
    } else if (a.invitedAt && daysSince(a.invitedAt, now) >= INVITATION_REMINDER_DAYS) {
      out.push({
        ...base,
        kind: 'INVITATION_NON_UTILISEE',
        severity: 'info',
        title: `${m.consultant} ne s’est pas encore connecté`,
        detail: `Invitation envoyée le ${frDate(a.invitedAt.slice(0, 10))} · ${about}`,
        link: dossier(m.id),
        actionLabel: 'Renvoyer',
      });
    }
  }

  // Facturation
  if (f.billableMonth) {
    out.push({
      ...base,
      kind: 'FACTURE_A_GENERER',
      severity: 'haute',
      title: `Facture de ${monthName(f.billableMonth)} à générer`,
      link: { path: '/admin', query: { onglet: 'factures' } },
      actionLabel: 'Générer',
    });
  }
  for (const i of f.overdueInvoices) {
    out.push({
      ...base,
      kind: 'FACTURE_EN_RETARD',
      severity: 'haute',
      title: `Facture ${i.number} impayée depuis le ${frDate(i.dueDate)}`,
      link: { path: `/admin/factures/${i.id}` },
      actionLabel: 'Voir la facture',
    });
  }
  return out;
}

/** Tri : urgence d'abord, puis ordre d'arrivée (stable). */
export function sortTodos(items: TodoItem[]): TodoItem[] {
  return items.map((t, i) => ({ t, i })).sort((x, y) => TODO_SEVERITY_ORDER[x.t.severity] - TODO_SEVERITY_ORDER[y.t.severity] || x.i - y.i).map((x) => x.t);
}
