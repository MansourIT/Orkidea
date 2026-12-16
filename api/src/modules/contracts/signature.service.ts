import type { SignatureRequestInput, User } from '../../../../shared/types';
import { isoIn, nowIso } from '../../core/clock';
import { newId, randomToken, sha256 } from '../../core/crypto';
import { fail } from '../../core/errors';
import type { Mail } from '../../core/mail';
import { loadCompany } from '../settings/settings.repository';
import { contractPdf } from './contracts.service';
import { signatureProvider, type SignatureProviderId } from './signature.provider';

/** Durée de validité du lien envoyé au signataire. */
export const SIGNATURE_LINK_TTL = 30 * 86_400_000;

interface ContractForSignature {
  id: string;
  number: string | null;
  status: string;
  mission_label: string;
  client: string;
  consultant: string;
}

/**
 * Envoi (ou relance) du contrat émis au signataire du client. La demande précédente encore en attente est remplacée
 * (son lien cesse de fonctionner). Premier envoi : le contrat passe « envoyé ». Retourne le courriel à envoyer.
 */
export async function requestSignature(
  db: D1Database,
  appUrl: string,
  by: User,
  contractId: string,
  input: SignatureRequestInput,
  providerId: SignatureProviderId = 'manuel',
): Promise<Mail> {
  const k = await db
    .prepare(
      `SELECT c.id, c.number, c.status, m.label AS mission_label, cl.name AS client, u.name AS consultant
       FROM contracts c JOIN missions m ON m.id = c.mission_id JOIN clients cl ON cl.id = m.client_id JOIN users u ON u.id = m.consultant_id
       WHERE c.id = ?`,
    )
    .bind(contractId)
    .first<ContractForSignature>();
  if (!k) throw fail(404, 'Contrat introuvable');
  if (!['EMIS', 'ENVOYE'].includes(k.status) || !k.number) {
    throw fail(409, k.status === 'BROUILLON' ? 'Émettez le contrat avant de l’envoyer' : 'Ce contrat est déjà signé ou annulé');
  }

  const token = randomToken();
  const now = nowIso();
  const expiresAt = isoIn(SIGNATURE_LINK_TTL);
  const resend = k.status === 'ENVOYE';
  const recipient = input.signerName ? `${input.signerName} <${input.signerEmail}>` : input.signerEmail;
  await db.batch([
    db.prepare(`UPDATE signature_requests SET status = 'REMPLACE', completed_at = ? WHERE contract_id = ? AND status = 'EN_ATTENTE'`).bind(now, k.id),
    db
      .prepare(
        `INSERT INTO signature_requests (id, contract_id, provider, signer_name, signer_email, message, token_hash, status, expires_at, created_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'EN_ATTENTE', ?, ?, ?)`,
      )
      .bind(newId(), k.id, providerId, input.signerName, input.signerEmail, input.message, await sha256(token), expiresAt, now, by.id),
    db.prepare(`UPDATE contracts SET status = 'ENVOYE', sent_at = COALESCE(sent_at, ?), updated_at = ? WHERE id = ? AND status IN ('EMIS', 'ENVOYE')`).bind(now, now, k.id),
    db
      .prepare('INSERT INTO contract_events (id, contract_id, action, actor, comment, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(newId(), k.id, 'ENVOI', by.id, `${resend ? 'Relance envoyée' : 'Envoyé pour signature'} à ${recipient}`, now),
  ]);

  const company = await loadCompany(db);
  return signatureProvider(providerId).requestMail({
    contract: { number: k.number, missionLabel: k.mission_label, client: k.client, consultant: k.consultant },
    signer: { name: input.signerName, email: input.signerEmail },
    message: input.message,
    link: `${appUrl}/api/public/contracts/${encodeURIComponent(token)}`,
    expiresOn: expiresAt.slice(0, 10),
    sender: { name: by.name, email: by.email },
    companyName: company.legalName,
  });
}

/**
 * Lien personnel du signataire : PDF du contrat émis. Refusé si le lien a expiré, a été remplacé par une relance
 * ou si le contrat a été annulé. La première ouverture est datée.
 */
export async function publicContractPdf(db: D1Database, bucket: R2Bucket, token: string): Promise<{ body: ReadableStream | Uint8Array; filename: string }> {
  const req = await db
    .prepare(
      `SELECT r.id, r.contract_id, r.status, r.expires_at, r.opened_at, c.status AS contract_status
       FROM signature_requests r JOIN contracts c ON c.id = r.contract_id WHERE r.token_hash = ?`,
    )
    .bind(await sha256(token))
    .first<{ id: string; contract_id: string; status: string; expires_at: string; opened_at: string | null; contract_status: string }>();
  if (!req) throw fail(404, 'Lien invalide');
  if (req.status === 'REMPLACE') throw fail(410, 'Ce lien a été remplacé par un envoi plus récent : utilisez le dernier email reçu');
  if (req.status === 'ANNULE' || req.contract_status === 'ANNULE') throw fail(410, 'Ce contrat a été annulé');
  if (req.status === 'EN_ATTENTE' && req.expires_at < nowIso()) throw fail(410, 'Ce lien a expiré : demandez un nouvel envoi');
  if (!req.opened_at) await db.prepare('UPDATE signature_requests SET opened_at = ? WHERE id = ? AND opened_at IS NULL').bind(nowIso(), req.id).run();
  return contractPdf(db, bucket, req.contract_id);
}
