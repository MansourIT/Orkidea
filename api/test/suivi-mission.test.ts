import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_COMPANY, type CompanySettings } from '../../shared/company';
import { DEMO_TEMPLATE } from '../../shared/contrats/modele-demo';
import type { MissionDossier, TodoItem } from '../../shared/suivi';
import type { ContractDetail } from '../../shared/types';
import { todosFor, type MissionFacts } from '../src/modules/mission-workflow/todo.rules';
import { ADMIN, CONSULTANT, call, captureMails, json, login, loginToken } from './helpers';

const BASE = '/api/admin/mission-workflow';
const dossier = async (admin: string, id: string) => json<MissionDossier>(await call(`${BASE}/missions/${id}`, { cookie: admin }));
const step = (d: MissionDossier, id: string) => d.steps.find((s) => s.id === id)!;
const todo = async (admin: string) => json<TodoItem[]>(await call(`${BASE}/todo`, { cookie: admin }));

async function invite(admin: string, missionId: string, when: 'maintenant' | 'signature') {
  const mails = captureMails();
  const res = await call(`${BASE}/missions/${missionId}/invite`, { method: 'POST', cookie: admin, body: { when } });
  const sent = [...mails];
  vi.restoreAllMocks();
  return { res, mails: sent };
}

const COMPANY: CompanySettings = {
  ...DEFAULT_COMPANY,
  capital: '1 000 €', siret: '98765432100019', rcs: 'Paris 987 654 321', address: '1 avenue des Orchidées', postalCode: '75008', city: 'Paris',
  representativeName: 'Camille Bernard', financialGuarantee: 'Garantie n° 123, Banque X',
};

/** Contrat émis puis envoyé sur une mission. */
async function sentContract(admin: string, missionId: string): Promise<ContractDetail> {
  await call('/api/admin/company', { method: 'PUT', cookie: admin, body: COMPANY });
  const { id: templateId } = await json<{ id: string }>(await call('/api/admin/contract-templates', { method: 'POST', cookie: admin, body: { name: 'Régie', body: DEMO_TEMPLATE } }));
  await call(`/api/admin/contract-templates/${templateId}/publish`, { method: 'POST', cookie: admin });
  const { id } = await json<{ id: string }>(await call('/api/admin/contracts', { method: 'POST', cookie: admin, body: { missionId, templateId } }));
  const draft = await json<ContractDetail>(await call(`/api/admin/contracts/${id}`, { cookie: admin }));
  await call(`/api/admin/contracts/${id}/issue`, { method: 'POST', cookie: admin, body: { baseUpdatedAt: draft.updatedAt } });
  const res = await call(`/api/admin/contracts/${id}/send`, { method: 'POST', cookie: admin, body: { signerName: 'Marie', signerEmail: 'marie@client.fr', message: null } });
  return json<ContractDetail>(res);
}

describe('Dossier de mission', () => {
  it('étapes calculées : contrat à générer, consultant à inviter, CRA d’octobre pas commencé', async () => {
    const admin = await login(ADMIN);
    const d = await dossier(admin, 'm-alpha');
    expect(d.mission).toMatchObject({ label: 'Projet Alpha', client: 'Client Alpha', consultant: 'Jean Dupont' });
    expect(d.referenceMonth).toBe('2026-10'); // aujourd'hui 27/11/2026 : dernier mois échu
    expect(d.steps.map((s) => [s.id, s.state])).toEqual([
      ['mission', 'FAIT'],
      ['contrat', 'A_FAIRE'],
      ['acces', 'A_FAIRE'],
      ['cra', 'EN_COURS'],
      ['facture', 'A_VENIR'],
      ['transmission', 'A_VENIR'],
    ]);
    expect(step(d, 'cra')).toMatchObject({ label: 'CRA octobre 2026', detail: 'pas encore commencé' });
    expect(d.next).toMatchObject({ kind: 'CONTRAT_A_GENERER' });
    expect(d.timesheets[0]).toEqual({ month: '2026-11', status: null, days: 0 });
    expect(d.timesheets.at(-1)!.month).toBe('2026-01');
    expect((await call(`${BASE}/missions/inconnue`, { cookie: admin })).status).toBe(404);
  });

  it('invitation immédiate : email au consultant, premier accès par le lien, étape « accès » faite', async () => {
    const admin = await login(ADMIN);
    const { res, mails } = await invite(admin, 'm-alpha', 'maintenant');
    expect(res.status).toBe(200);
    expect(step(await json<MissionDossier>(res), 'acces')).toMatchObject({ state: 'EN_COURS', detail: 'invité le 27/11/2026' });
    expect(mails).toHaveLength(1);
    expect(mails[0]).toMatchObject({ to: CONSULTANT, subject: 'Votre accès Orkidea CRA' });

    // Le lien d'invitation ouvre une session (comme un lien de connexion), une seule fois.
    const token = loginToken(mails[0].links[0]);
    expect((await call('/api/auth/callback', { method: 'POST', body: { token } })).status).toBe(200);
    expect((await call('/api/auth/callback', { method: 'POST', body: { token } })).status).not.toBe(200);
    expect(step(await dossier(admin, 'm-alpha'), 'acces')).toMatchObject({ state: 'FAIT', detail: 'connecté le 27/11/2026' });
  });

  it('invitation programmée : envoyée au dépôt du contrat signé', async () => {
    const admin = await login(ADMIN);
    const k = await sentContract(admin, 'm-alpha');
    const programmed = await invite(admin, 'm-alpha', 'signature');
    expect(programmed.mails).toHaveLength(0);
    const d = await dossier(admin, 'm-alpha');
    expect(step(d, 'acces')).toMatchObject({ state: 'EN_COURS', detail: 'invitation à la signature' });
    expect(step(d, 'contrat')).toMatchObject({ state: 'EN_COURS', detail: 'envoyé le 27/11/2026, à signer' });

    const mails = captureMails();
    const up = await call(`/api/admin/contracts/${k.id}/signed?signedOn=2026-11-27`, { method: 'PUT', cookie: admin, raw: { data: new TextEncoder().encode('%PDF-1.4 signé'), type: 'application/pdf' } });
    expect(up.status).toBe(200);
    expect(mails.filter((m) => m.subject === 'Votre accès Orkidea CRA').map((m) => m.to)).toEqual([CONSULTANT]);
    vi.restoreAllMocks();
    const after = await dossier(admin, 'm-alpha');
    expect(step(after, 'contrat')).toMatchObject({ state: 'FAIT', detail: 'signé le 27/11/2026' });
    expect(after.access.inviteOnSignature).toBe(false);
    expect(after.journal.map((e) => e.text)).toEqual(expect.arrayContaining(['Mission créée', 'Contrat signé (signé le 27/11/2026)', `Invitation envoyée à Jean Dupont`]));
  });

  it('CRA d’octobre validé : facture à générer (haute priorité)', async () => {
    const consultant = await login(CONSULTANT);
    const entries = ['2026-10-05', '2026-10-06'].map((date) => ({ date, activityId: 'a-gamma-sup', quantity: 1 }));
    expect((await call('/api/timesheets/2026-10', { method: 'PUT', cookie: consultant, body: { entries } })).status).toBe(200);
    expect((await call('/api/timesheets/2026-10/submit', { method: 'POST', cookie: consultant })).status).toBe(200);

    const admin = await login(ADMIN);
    const d = await dossier(admin, 'm-gamma');
    expect(step(d, 'cra')).toMatchObject({ state: 'FAIT', detail: 'validé · 2 j' });
    expect(step(d, 'facture')).toMatchObject({ state: 'A_FAIRE', detail: 'à générer' });
    const items = await todo(admin);
    expect(items[0]).toMatchObject({ kind: 'FACTURE_A_GENERER', severity: 'haute', missionId: 'm-gamma', title: 'Facture de octobre 2026 à générer' });
  });

  it('liste « À faire » : brouillons et actions des missions actives ; réservée à l’administration', async () => {
    const admin = await login(ADMIN);
    await call(`${BASE}/drafts/d-1`, { method: 'PUT', cookie: admin, body: { title: 'Client Beta · Data', step: 1, data: {} } });
    const items = await todo(admin);
    expect(items.filter((t) => t.kind === 'CONTRAT_A_GENERER').map((t) => t.missionId).sort()).toEqual(['m-alpha', 'm-beta', 'm-gamma']);
    expect(items.find((t) => t.kind === 'BROUILLON_MISSION')).toMatchObject({ detail: 'Client Beta · Data', link: { path: '/admin/nouvelle-mission', query: { brouillon: 'd-1' } } });

    const consultant = await login(CONSULTANT);
    expect((await call(`${BASE}/todo`, { cookie: consultant })).status).toBe(403);
    expect((await call(`${BASE}/missions/m-alpha`, { cookie: consultant })).status).toBe(403);
  });
});

describe('Règles de la liste « À faire »', () => {
  const now = new Date('2026-11-27T10:00:00Z');
  const facts = (p: Partial<MissionFacts>): MissionFacts => ({
    mission: { id: 'm', label: 'Factory', client: 'Altarea', consultant: 'Siham', active: true },
    contract: { id: 'k', number: 'CS-2026-001', status: 'SIGNE', sentAt: '2026-11-01T10:00:00Z' },
    access: { invitedAt: '2026-11-01T10:00:00Z', lastLoginAt: '2026-11-02T10:00:00Z', inviteOnSignature: false },
    billableMonth: null,
    overdueInvoices: [],
    ...p,
  });
  const kinds = (f: MissionFacts) => todosFor(f, now).map((t) => t.kind);

  it('mission à jour : rien à faire ; mission désactivée : ignorée', () => {
    expect(kinds(facts({}))).toEqual([]);
    expect(kinds(facts({ mission: { id: 'm', label: 'x', client: 'y', consultant: 'z', active: false }, contract: null }))).toEqual([]);
  });

  it('relance de signature après 7 jours seulement', () => {
    expect(kinds(facts({ contract: { id: 'k', number: 'CS-1', status: 'ENVOYE', sentAt: '2026-11-21T10:00:00Z' } }))).toEqual([]);
    const [t] = todosFor(facts({ contract: { id: 'k', number: 'CS-1', status: 'ENVOYE', sentAt: '2026-11-20T09:00:00Z' } }), now);
    expect(t).toMatchObject({ kind: 'CONTRAT_NON_SIGNE', severity: 'haute', title: 'Contrat CS-1 non signé depuis 7 jours', link: { path: '/admin/contrats/k' } });
  });

  it('accès : à inviter, invitation programmée (rien), invitation non utilisée après 3 jours', () => {
    expect(kinds(facts({ access: { invitedAt: null, lastLoginAt: null, inviteOnSignature: false } }))).toEqual(['ACCES_A_ENVOYER']);
    expect(kinds(facts({ access: { invitedAt: null, lastLoginAt: null, inviteOnSignature: true } }))).toEqual([]);
    expect(kinds(facts({ access: { invitedAt: '2026-11-25T10:00:00Z', lastLoginAt: null, inviteOnSignature: false } }))).toEqual([]);
    expect(kinds(facts({ access: { invitedAt: '2026-11-24T10:00:00Z', lastLoginAt: null, inviteOnSignature: false } }))).toEqual(['INVITATION_NON_UTILISEE']);
  });

  it('factures : à générer et en retard', () => {
    expect(kinds(facts({ billableMonth: '2026-10', overdueInvoices: [{ id: 'i', number: 'F-2026-003', dueDate: '2026-11-15' }] }))).toEqual(['FACTURE_A_GENERER', 'FACTURE_EN_RETARD']);
  });
});
