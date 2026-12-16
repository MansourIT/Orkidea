import { addMonths, frDate, monthName, monthOf, todayInParis } from '../../../../shared/dates';
import type { DossierEvent, DossierInvoice, DossierTimesheet, MissionDossier, MissionStep, TodoItem } from '../../../../shared/suivi';
import type { ContractStatus, TimesheetStatus, User } from '../../../../shared/types';
import { fail } from '../../core/errors';
import { lastSignatureRequest } from '../contracts/signature.repository';
import { billableMissionIds } from '../invoices/invoices.service';
import { listDrafts } from './mission-workflow.service';
import { sortTodos, todosFor, type MissionFacts } from './todo.rules';

/** Suivi des missions : faits lus en base (en lots), puis règles pures (todo.rules) et étapes du dossier. */

interface MissionRow {
  id: string;
  label: string;
  active: number;
  invite_on_signature: number;
  client: string;
  consultant: string;
  invited_at: string | null;
  last_login_at: string | null;
}

interface ContractRow {
  id: string;
  mission_id: string;
  number: string | null;
  status: ContractStatus;
  sent_at: string | null;
}

/** Faits de suivi de toutes les missions (ou d'une seule), en quatre requêtes quel que soit le nombre de missions. */
async function loadFacts(db: D1Database, today: string, missionId?: string): Promise<MissionFacts[]> {
  const only = missionId ? 'WHERE m.id = ?' : '';
  const args = missionId ? [missionId] : [];
  const [missions, contracts, billable, overdue] = await Promise.all([
    db
      .prepare(
        `SELECT m.id, m.label, m.active, m.invite_on_signature, cl.name AS client, u.name AS consultant, u.invited_at, u.last_login_at
         FROM missions m JOIN clients cl ON cl.id = m.client_id JOIN users u ON u.id = m.consultant_id ${only} ORDER BY cl.name, m.label`,
      )
      .bind(...args)
      .all<MissionRow>(),
    db
      .prepare(
        `SELECT c.id, c.mission_id, c.number, c.status, c.sent_at FROM contracts c
         WHERE c.status != 'ANNULE' ${missionId ? 'AND c.mission_id = ?' : ''}
           AND c.rowid = (SELECT c2.rowid FROM contracts c2 WHERE c2.mission_id = c.mission_id AND c2.status != 'ANNULE' ORDER BY c2.created_at DESC, c2.rowid DESC LIMIT 1)`,
      )
      .bind(...args)
      .all<ContractRow>(),
    billableMissionIds(db, addMonths(monthOf(today), -1)),
    db
      .prepare(
        `SELECT id, number, mission_id, due_date FROM invoices
         WHERE kind = 'FACTURE' AND status IN ('EMISE', 'ENVOYEE') AND due_date < ? ${missionId ? 'AND mission_id = ?' : ''} ORDER BY due_date`,
      )
      .bind(today, ...args)
      .all<{ id: string; number: string | null; mission_id: string; due_date: string }>(),
  ]);
  const contractOf = new Map(contracts.results.map((c) => [c.mission_id, c]));
  const billableSet = new Set(billable);
  const prev = addMonths(monthOf(today), -1);
  return missions.results.map((m) => {
    const k = contractOf.get(m.id);
    return {
      mission: { id: m.id, label: m.label, client: m.client, consultant: m.consultant, active: !!m.active },
      contract: k ? { id: k.id, number: k.number, status: k.status, sentAt: k.sent_at } : null,
      access: { invitedAt: m.invited_at, lastLoginAt: m.last_login_at, inviteOnSignature: !!m.invite_on_signature },
      billableMonth: billableSet.has(m.id) ? prev : null,
      overdueInvoices: overdue.results.filter((i) => i.mission_id === m.id).map((i) => ({ id: i.id, number: i.number, dueDate: i.due_date })),
    };
  });
}

/** Liste « À faire » de l'administration : brouillons de l'assistant, puis actions de suivi de toutes les missions actives. */
export async function todoList(db: D1Database, by: User, now = new Date()): Promise<TodoItem[]> {
  const today = todayInParis(now);
  const [facts, drafts] = await Promise.all([loadFacts(db, today), listDrafts(db, by)]);
  const items: TodoItem[] = drafts.map((d) => ({
    kind: 'BROUILLON_MISSION',
    severity: 'info',
    title: 'Mission en cours de création',
    detail: d.title,
    missionId: null,
    link: { path: '/admin/nouvelle-mission', query: { brouillon: d.id } },
    actionLabel: 'Reprendre',
  }));
  for (const f of facts) items.push(...todosFor(f, now));
  return sortTodos(items);
}

// ---------------------------------------------------------------- Dossier

interface DossierMissionRow {
  id: string;
  label: string;
  client_id: string;
  client: string;
  consultant_id: string;
  consultant: string;
  email: string;
  start_date: string;
  end_date: string | null;
  tjm: number | null;
  active: number;
  client_validation: number;
  validator_name: string | null;
  invite_on_signature: number;
  invited_at: string | null;
  last_login_at: string | null;
  created_at: string;
}

const CONTRACT_EVENT_TEXT: Record<string, (comment: string | null) => string> = {
  CREATION: () => 'Contrat généré en brouillon',
  MODIFICATION: () => 'Texte du contrat ajusté',
  EMISSION: (c) => `Contrat ${c ?? ''} émis`.replace('  ', ' '),
  ENVOI: (c) => c ?? 'Contrat envoyé au client',
  SIGNATURE: (c) => `Contrat signé${c ? ` (${c.charAt(0).toLowerCase()}${c.slice(1)})` : ''}`,
  ANNULATION: (c) => `Contrat annulé${c ? ` : ${c}` : ''}`,
};

/** Mois de référence des étapes CRA et facture : dernier mois échu de la mission, sinon le mois en cours ; null si elle n'a pas commencé. */
export function referenceMonth(startDate: string, endDate: string | null, today: string): string | null {
  const current = monthOf(today);
  const start = monthOf(startDate);
  if (start > current) return null;
  const end = endDate ? monthOf(endDate) : null;
  const lastElapsed = addMonths(current, -1);
  if (start > lastElapsed) return current;
  return end && end < lastElapsed ? end : lastElapsed;
}

interface StepInput {
  contract: MissionDossier['contract'];
  access: MissionDossier['access'];
  ref: string | null;
  refTimesheet: DossierTimesheet | null;
  refInvoice: DossierInvoice | null;
  refBillable: boolean;
  startDate: string;
}

/** Les six étapes du dossier, de la création de la mission à la transmission de la facture (lot ultérieur). */
export function computeSteps(s: StepInput): MissionStep[] {
  const day = (iso: string) => frDate(iso.slice(0, 10));
  const k = s.contract;
  const contract: MissionStep = !k
    ? { id: 'contrat', label: 'Contrat', state: 'A_FAIRE', detail: 'à générer' }
    : k.status === 'SIGNE'
      ? { id: 'contrat', label: 'Contrat', state: 'FAIT', detail: k.signedOn ? `signé le ${frDate(k.signedOn)}` : 'signé' }
      : k.status === 'ENVOYE'
        ? { id: 'contrat', label: 'Contrat', state: 'EN_COURS', detail: k.sentAt ? `envoyé le ${day(k.sentAt)}, à signer` : 'envoyé, à signer' }
        : { id: 'contrat', label: 'Contrat', state: 'A_FAIRE', detail: k.status === 'EMIS' ? `${k.number} émis, à envoyer` : 'brouillon à émettre' };

  const a = s.access;
  const access: MissionStep = a.lastLoginAt
    ? { id: 'acces', label: 'Accès consultant', state: 'FAIT', detail: `connecté le ${day(a.lastLoginAt)}` }
    : a.invitedAt
      ? { id: 'acces', label: 'Accès consultant', state: 'EN_COURS', detail: `invité le ${day(a.invitedAt)}` }
      : a.inviteOnSignature
        ? { id: 'acces', label: 'Accès consultant', state: 'EN_COURS', detail: 'invitation à la signature' }
        : { id: 'acces', label: 'Accès consultant', state: 'A_FAIRE', detail: 'à inviter' };

  let cra: MissionStep;
  let invoice: MissionStep;
  if (!s.ref) {
    cra = { id: 'cra', label: 'CRA', state: 'A_VENIR', detail: `dès le ${frDate(s.startDate)}` };
    invoice = { id: 'facture', label: 'Facture', state: 'A_VENIR', detail: 'après le premier CRA' };
  } else {
    const month = monthName(s.ref);
    const st = s.refTimesheet?.status ?? null;
    cra =
      st === 'VALIDE' || st === 'CLOTURE'
        ? { id: 'cra', label: `CRA ${month}`, state: 'FAIT', detail: `validé · ${s.refTimesheet!.days} j` }
        : st === 'SOUMIS'
          ? { id: 'cra', label: `CRA ${month}`, state: 'EN_COURS', detail: 'soumis, à valider' }
          : st === 'REJETE'
            ? { id: 'cra', label: `CRA ${month}`, state: 'EN_COURS', detail: 'rejeté, à corriger par le consultant' }
            : { id: 'cra', label: `CRA ${month}`, state: 'EN_COURS', detail: st ? 'saisie en cours' : 'pas encore commencé' };
    const inv = s.refInvoice;
    invoice = inv
      ? inv.status === 'PAYEE'
        ? { id: 'facture', label: `Facture ${month}`, state: 'FAIT', detail: `payée le ${frDate(inv.paidOn!)}` }
        : inv.status === 'BROUILLON'
          ? { id: 'facture', label: `Facture ${month}`, state: 'A_FAIRE', detail: 'brouillon à émettre' }
          : { id: 'facture', label: `Facture ${month}`, state: 'EN_COURS', detail: inv.dueDate ? `${inv.number}, échéance ${frDate(inv.dueDate)}` : `${inv.number} émise` }
      : s.refBillable
        ? { id: 'facture', label: `Facture ${month}`, state: 'A_FAIRE', detail: 'à générer' }
        : { id: 'facture', label: `Facture ${month}`, state: 'A_VENIR', detail: 'après validation du CRA' };
  }

  return [
    { id: 'mission', label: 'Mission', state: 'FAIT', detail: 'créée' },
    contract,
    access,
    cra,
    invoice,
    { id: 'transmission', label: 'Facture électronique', state: 'A_VENIR', detail: 'transmission à la PA (à venir)' },
  ];
}

export async function getDossier(db: D1Database, missionId: string, now = new Date()): Promise<MissionDossier> {
  const today = todayInParis(now);
  const m = await db
    .prepare(
      `SELECT m.id, m.label, m.client_id, cl.name AS client, m.consultant_id, u.name AS consultant, u.email, m.start_date, m.end_date, m.tjm, m.active,
              m.client_validation, m.validator_name, m.invite_on_signature, u.invited_at, u.last_login_at, m.created_at
       FROM missions m JOIN clients cl ON cl.id = m.client_id JOIN users u ON u.id = m.consultant_id WHERE m.id = ?`,
    )
    .bind(missionId)
    .first<DossierMissionRow>();
  if (!m) throw fail(404, 'Mission introuvable');

  const lastMonth = monthOf(m.end_date && m.end_date < today ? m.end_date : today);
  const [contractRow, timesheets, invoices, events, facts] = await Promise.all([
    db
      .prepare(
        `SELECT c.id, c.number, c.status, c.issued_at, c.sent_at, c.signed_on, t.name AS template
         FROM contracts c JOIN contract_template_versions v ON v.id = c.template_version_id JOIN contract_templates t ON t.id = v.template_id
         WHERE c.mission_id = ? AND c.status != 'ANNULE' ORDER BY c.created_at DESC, c.rowid DESC LIMIT 1`,
      )
      .bind(missionId)
      .first<{ id: string; number: string | null; status: ContractStatus; issued_at: string | null; sent_at: string | null; signed_on: string | null; template: string }>(),
    db
      .prepare(
        `SELECT t.month, t.status, t.submitted_at, t.validated_at,
                (SELECT COALESCE(SUM(e.quantity), 0) FROM entries e JOIN activities a ON a.id = e.activity_id WHERE e.timesheet_id = t.id AND a.mission_id = ?1) AS days
         FROM timesheets t WHERE t.consultant_id = ?2 AND t.month BETWEEN ?3 AND ?4 ORDER BY t.month DESC`,
      )
      .bind(missionId, m.consultant_id, monthOf(m.start_date), lastMonth)
      .all<{ month: string; status: TimesheetStatus; submitted_at: string | null; validated_at: string | null; days: number }>(),
    db
      .prepare(
        `SELECT i.id, i.number, i.month, i.status, i.total_ht AS totalHt, i.due_date AS dueDate, i.paid_on AS paidOn, i.issue_date
         FROM invoices i WHERE i.mission_id = ? AND i.kind = 'FACTURE'
           AND NOT EXISTS (SELECT 1 FROM invoices a WHERE a.credited_invoice_id = i.id AND a.kind = 'AVOIR' AND a.status != 'BROUILLON')
         ORDER BY i.month DESC, i.created_at DESC`,
      )
      .bind(missionId)
      .all<DossierInvoice & { issue_date: string | null }>(),
    db
      .prepare(
        `SELECT e.action, e.comment, e.created_at FROM contract_events e JOIN contracts c ON c.id = e.contract_id
         WHERE c.mission_id = ? ORDER BY e.created_at DESC LIMIT 30`,
      )
      .bind(missionId)
      .all<{ action: string; comment: string | null; created_at: string }>(),
    loadFacts(db, today, missionId),
  ]);

  const contract = contractRow
    ? {
        id: contractRow.id,
        number: contractRow.number,
        status: contractRow.status,
        template: contractRow.template,
        issuedAt: contractRow.issued_at,
        sentAt: contractRow.sent_at,
        signedOn: contractRow.signed_on,
        signature: await lastSignatureRequest(db, contractRow.id),
      }
    : null;
  const access = { email: m.email, invitedAt: m.invited_at, lastLoginAt: m.last_login_at, inviteOnSignature: !!m.invite_on_signature };

  // CRA de chaque mois de la mission jusqu'au mois de référence (mois sans CRA compris).
  const byMonth = new Map(timesheets.results.map((t) => [t.month, t]));
  const months: DossierTimesheet[] = [];
  for (let mo = lastMonth; mo >= monthOf(m.start_date); mo = addMonths(mo, -1)) {
    const t = byMonth.get(mo);
    months.push({ month: mo, status: t?.status ?? null, days: t?.days ?? 0 });
  }

  const ref = referenceMonth(m.start_date, m.end_date, today);
  const invoiceList: DossierInvoice[] = invoices.results.map(({ issue_date: _, ...i }) => i);
  const fact = facts[0]!;
  const steps = computeSteps({
    contract,
    access,
    ref,
    refTimesheet: ref ? (months.find((t) => t.month === ref) ?? null) : null,
    refInvoice: ref ? (invoiceList.find((i) => i.month === ref) ?? null) : null,
    refBillable: !!fact.billableMonth && fact.billableMonth === ref,
    startDate: m.start_date,
  });

  const journal: DossierEvent[] = [
    { at: m.created_at.includes('T') ? m.created_at : `${m.created_at.replace(' ', 'T')}Z`, text: 'Mission créée' },
    ...events.results.map((e) => ({ at: e.created_at, text: CONTRACT_EVENT_TEXT[e.action]?.(e.comment) ?? e.action })),
    ...(m.invited_at ? [{ at: m.invited_at, text: `Invitation envoyée à ${m.consultant}` }] : []),
    ...(m.last_login_at ? [{ at: m.last_login_at, text: `Dernière connexion de ${m.consultant}` }] : []),
    ...timesheets.results.flatMap((t) => [
      ...(t.submitted_at ? [{ at: t.submitted_at, text: `CRA de ${monthName(t.month)} soumis` }] : []),
      ...(t.validated_at ? [{ at: t.validated_at, text: `CRA de ${monthName(t.month)} validé` }] : []),
    ]),
    ...invoices.results.flatMap((i) => [
      ...(i.issue_date && i.number ? [{ at: `${i.issue_date}T12:00:00Z`, text: `Facture ${i.number} émise` }] : []),
      ...(i.paidOn ? [{ at: `${i.paidOn}T12:00:00Z`, text: `Facture ${i.number} payée` }] : []),
    ]),
  ]
    .sort((x, y) => (x.at < y.at ? 1 : x.at > y.at ? -1 : 0))
    .slice(0, 25);

  return {
    mission: {
      id: m.id,
      label: m.label,
      client: m.client,
      clientId: m.client_id,
      consultant: m.consultant,
      consultantId: m.consultant_id,
      startDate: m.start_date,
      endDate: m.end_date,
      tjm: m.tjm,
      active: !!m.active,
      clientValidation: !!m.client_validation,
      validatorName: m.validator_name,
    },
    steps,
    referenceMonth: ref,
    next: sortTodos(todosFor(fact, now))[0] ?? null,
    billableMonth: fact.billableMonth,
    contract,
    access,
    timesheets: months,
    invoices: invoiceList,
    journal,
  };
}
