import { frDate } from '../../../../shared/dates';
import { nowIso } from '../../core/clock';
import { fail } from '../../core/errors';
import { button, escapeHtml, layout, type Mail } from '../../core/mail';
import { INVITATION_TTL, createInvitationToken } from '../auth/auth.service';

/**
 * Accès du consultant porté : invitation à se connecter pour saisir son CRA.
 * Le lien ouvre la même page de connexion qu'un lien demandé par le consultant (usage unique), mais reste valable 7 jours.
 */

interface MissionForAccess {
  id: string;
  label: string;
  client: string;
  start_date: string;
  consultant_id: string;
  consultant: string;
  email: string;
  active: number;
}

async function missionForAccess(db: D1Database, missionId: string): Promise<MissionForAccess> {
  const m = await db
    .prepare(
      `SELECT m.id, m.label, cl.name AS client, m.start_date, m.consultant_id, u.name AS consultant, u.email, u.active
       FROM missions m JOIN clients cl ON cl.id = m.client_id JOIN users u ON u.id = m.consultant_id WHERE m.id = ?`,
    )
    .bind(missionId)
    .first<MissionForAccess>();
  if (!m) throw fail(404, 'Mission introuvable');
  return m;
}

function invitationMail(appUrl: string, m: MissionForAccess, token: string, sender: { name: string; email: string }): Mail {
  const link = `${appUrl}/connexion?token=${encodeURIComponent(token)}`;
  return {
    to: m.email,
    toName: m.consultant,
    replyTo: sender,
    subject: 'Votre accès Orkidea CRA',
    html: layout(
      'Bienvenue sur Orkidea CRA',
      `<p>Bonjour ${escapeHtml(m.consultant)},</p>
       <p>Votre mission <b>${escapeHtml(m.label)}</b> chez ${escapeHtml(m.client)} démarre le ${frDate(m.start_date)}.
          Chaque mois, vous saisirez vos jours travaillés dans votre compte rendu d’activité (CRA).</p>
       ${button(link, 'Accéder à mon CRA')}
       <p style="font-size:12px;color:#888">Lien personnel valable ${INVITATION_TTL / 86_400_000} jours, utilisable une fois. Ensuite, connectez-vous avec votre adresse ${escapeHtml(m.email)} : un lien vous est envoyé à chaque connexion, sans mot de passe.</p>`,
    ),
  };
}

/** Invitation immédiate du consultant de la mission. Annule une éventuelle invitation programmée. Retourne l'email à envoyer. */
export async function inviteNow(db: D1Database, appUrl: string, by: { name: string; email: string }, missionId: string): Promise<Mail> {
  const m = await missionForAccess(db, missionId);
  if (!m.active) throw fail(409, 'Le compte de ce consultant est désactivé : réactivez-le dans l’onglet Consultants');
  const token = await createInvitationToken(db, m.consultant_id);
  await db.batch([
    db.prepare('UPDATE users SET invited_at = ? WHERE id = ?').bind(nowIso(), m.consultant_id),
    db.prepare('UPDATE missions SET invite_on_signature = 0 WHERE id = ?').bind(missionId),
  ]);
  return invitationMail(appUrl, m, token, by);
}

/**
 * Invitation programmée au dépôt du contrat signé. Si le contrat de la mission est déjà signé, l'invitation part tout de suite
 * (retourne l'email) ; sinon elle est mémorisée (retourne null).
 */
export async function inviteOnSignature(db: D1Database, appUrl: string, by: { name: string; email: string }, missionId: string): Promise<Mail | null> {
  await missionForAccess(db, missionId);
  const signed = await db.prepare(`SELECT 1 AS ok FROM contracts WHERE mission_id = ? AND status = 'SIGNE'`).bind(missionId).first();
  if (signed) return inviteNow(db, appUrl, by, missionId);
  await db.prepare('UPDATE missions SET invite_on_signature = 1 WHERE id = ?').bind(missionId).run();
  return null;
}

/** Après le dépôt d'un contrat signé : envoie l'invitation programmée de sa mission, s'il y en a une. */
export async function invitationAfterSignature(db: D1Database, appUrl: string, by: { name: string; email: string }, contractId: string): Promise<Mail | null> {
  const row = await db
    .prepare('SELECT m.id FROM contracts c JOIN missions m ON m.id = c.mission_id WHERE c.id = ? AND m.invite_on_signature = 1')
    .bind(contractId)
    .first<{ id: string }>();
  return row ? inviteNow(db, appUrl, by, row.id) : null;
}
