import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_COMPANY, type CompanySettings } from '../../shared/company';
import { DEMO_TEMPLATE } from '../../shared/contrats/modele-demo';
import type { ApiError, ContractDetail } from '../../shared/types';
import { ADMIN, CONSULTANT, call, captureMails, json, login } from './helpers';

const COMPANY: CompanySettings = {
  ...DEFAULT_COMPANY,
  capital: '1 000 €',
  siret: '98765432100019',
  rcs: 'Paris 987 654 321',
  address: '1 avenue des Orchidées',
  postalCode: '75008',
  city: 'Paris',
  representativeName: 'Camille Bernard',
  financialGuarantee: 'Garantie n° 123, Banque X',
};

const SIGNER = { signerName: 'Claire Martin', signerEmail: 'c.martin@client-alpha.fr', message: 'Bonne réception,\nà votre disposition.' };

/** Contrat émis sur la mission m-alpha. */
async function issued(admin: string): Promise<ContractDetail> {
  await call('/api/admin/company', { method: 'PUT', cookie: admin, body: COMPANY });
  const { id: templateId } = await json<{ id: string }>(await call('/api/admin/contract-templates', { method: 'POST', cookie: admin, body: { name: 'Régie', body: DEMO_TEMPLATE } }));
  await call(`/api/admin/contract-templates/${templateId}/publish`, { method: 'POST', cookie: admin });
  const { id } = await json<{ id: string }>(await call('/api/admin/contracts', { method: 'POST', cookie: admin, body: { missionId: 'm-alpha', templateId } }));
  const draft = await json<ContractDetail>(await call(`/api/admin/contracts/${id}`, { cookie: admin }));
  const res = await call(`/api/admin/contracts/${id}/issue`, { method: 'POST', cookie: admin, body: { baseUpdatedAt: draft.updatedAt } });
  expect(res.status).toBe(200);
  return json<ContractDetail>(res);
}

async function send(admin: string, id: string, body: object = SIGNER): Promise<{ res: Response; link?: string; subject?: string; to?: string }> {
  const mails = captureMails();
  const res = await call(`/api/admin/contracts/${id}/send`, { method: 'POST', cookie: admin, body });
  const mail = mails.at(-1);
  vi.restoreAllMocks();
  return { res, link: mail?.links[0], subject: mail?.subject, to: mail?.to };
}

/** Le lien de l'email pointe vers l'API publique : on l'appelle tel quel. */
const open = (link: string) => call(new URL(link).pathname);

describe('Envoi du contrat pour signature', () => {
  it('envoi au signataire du client : lien personnel vers le PDF, contrat « envoyé », ouverture datée', async () => {
    const admin = await login(ADMIN);
    const c = await issued(admin);
    const { res, link, subject, to } = await send(admin, c.id);
    expect(res.status).toBe(200);
    const sent = await json<ContractDetail>(res);
    expect(sent.status).toBe('ENVOYE');
    expect(sent.signature).toMatchObject({ signerName: 'Claire Martin', signerEmail: 'c.martin@client-alpha.fr', status: 'EN_ATTENTE', openedAt: null });
    expect(sent.events[0]).toMatchObject({ action: 'ENVOI', comment: 'Envoyé pour signature à Claire Martin <c.martin@client-alpha.fr>' });
    expect(to).toBe('c.martin@client-alpha.fr');
    expect(subject).toBe(`Contrat ${c.number} à signer – ${c.mission.label}`);
    expect(link).toMatch(/\/api\/public\/contracts\//);

    const pdf = await open(link!);
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    expect(new TextDecoder().decode(new Uint8Array(await pdf.arrayBuffer()).slice(0, 5))).toBe('%PDF-');
    const after = await json<ContractDetail>(await call(`/api/admin/contracts/${c.id}`, { cookie: admin }));
    expect(after.signature!.openedAt).toBeTruthy();
  });

  it('relance : le lien précédent est remplacé', async () => {
    const admin = await login(ADMIN);
    const c = await issued(admin);
    const first = await send(admin, c.id);
    const second = await send(admin, c.id, { ...SIGNER, signerEmail: 'achats@client-alpha.fr', message: null });
    expect(second.res.status).toBe(200);
    expect((await json<ContractDetail>(second.res)).events[0].comment).toBe('Relance envoyée à Claire Martin <achats@client-alpha.fr>');

    const old = await open(first.link!);
    expect(old.status).toBe(410);
    expect((await json<ApiError>(old)).error).toMatch(/remplacé/);
    expect((await open(second.link!)).status).toBe(200);
  });

  it('le dépôt du PDF signé clôt la demande ; plus de relance ensuite', async () => {
    const admin = await login(ADMIN);
    const c = await issued(admin);
    const { link } = await send(admin, c.id);
    const pdf = new TextEncoder().encode('%PDF-1.4 signé');
    const up = await call(`/api/admin/contracts/${c.id}/signed?signedOn=2026-11-27`, { method: 'PUT', cookie: admin, raw: { data: pdf, type: 'application/pdf' } });
    expect(up.status).toBe(200);
    expect((await json<ContractDetail>(up)).signature!.status).toBe('SIGNE');
    // Contrat signé : plus de relance ; le lien reste utilisable pour relire le PDF émis.
    expect((await send(admin, c.id)).res.status).toBe(409);
    expect((await open(link!)).status).toBe(200);
  });

  it('contrat annulé ou lien expiré : lien refusé', async () => {
    const admin = await login(ADMIN);
    const c = await issued(admin);
    const { link } = await send(admin, c.id);
    vi.setSystemTime(new Date('2026-12-28T10:00:00Z')); // 31 jours plus tard
    expect((await open(link!)).status).toBe(410);
    vi.setSystemTime(new Date('2026-11-27T10:00:00Z'));
    expect((await open(link!)).status).toBe(200);

    await call(`/api/admin/contracts/${c.id}/cancel`, { method: 'POST', cookie: admin, body: { reason: 'Mission reportée' } });
    const cancelled = await open(link!);
    expect(cancelled.status).toBe(410);
    expect((await json<ApiError>(cancelled)).error).toMatch(/annulé/);
    expect((await open('https://x/api/public/contracts/jeton-inconnu-123')).status).toBe(404);
  });

  it('email du signataire invalide refusé ; réservé à l’administration', async () => {
    const admin = await login(ADMIN);
    const c = await issued(admin);
    const consultant = await login(CONSULTANT);
    expect((await call(`/api/admin/contracts/${c.id}/send`, { method: 'POST', cookie: consultant, body: SIGNER })).status).toBe(403);
    expect((await send(admin, c.id, { ...SIGNER, signerEmail: 'pas-un-email' })).res.status).toBe(400);
  });
});
