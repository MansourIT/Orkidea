import type { MissionDossierCreated, MissionDraft, MissionDraftSummary, User } from '../../../../shared/types';
import { nowIso } from '../../core/clock';
import { newId } from '../../core/crypto';
import { fail } from '../../core/errors';
import type { ClientCreate, MissionBody } from '../admin/admin.schemas';
import * as admin from '../admin/admin.service';

/**
 * Assistant « Nouvelle mission » : orchestre les règles existantes du back-office
 * (clients, utilisateurs, missions) sans en introduire de nouvelles.
 */

export interface DossierCommand {
  client: { id: string } | { create: ClientCreate };
  consultant: { id: string } | { create: { email: string; name: string; qualification?: string | null } };
  mission: MissionBody;
  draftId?: string;
}

/**
 * Crée la mission et, si besoin, le client et le consultant, en une seule transaction :
 * en cas d'erreur, rien n'est créé (pas de client ou de consultant orphelin).
 */
export async function createDossier(db: D1Database, by: User, cmd: DossierCommand): Promise<MissionDossierCreated> {
  const stmts: D1PreparedStatement[] = [];

  let clientId: string;
  if ('id' in cmd.client) {
    clientId = cmd.client.id;
    await admin.ensureExists(db, 'clients', clientId, 'Client');
  } else {
    clientId = newId();
    stmts.push(admin.clientWrite(db, admin.toClient(clientId, cmd.client.create), true));
  }

  let consultantId: string;
  if ('id' in cmd.consultant) {
    consultantId = cmd.consultant.id;
    await admin.ensureExists(db, 'users', consultantId, 'Consultant');
  } else {
    const c = cmd.consultant.create;
    if (await admin.emailTaken(db, c.email)) throw fail(409, `Un utilisateur existe déjà avec l’email ${c.email} : choisissez-le dans la liste`);
    consultantId = newId();
    stmts.push(admin.userInsertStmt(db, consultantId, { ...c, role: 'consultant' }));
  }

  const missionId = newId();
  stmts.push(...(await admin.missionInsertStmts(db, missionId, consultantId, clientId, cmd.mission)));
  if (cmd.draftId) stmts.push(db.prepare('DELETE FROM mission_drafts WHERE id = ? AND created_by = ?').bind(cmd.draftId, by.id));

  try {
    await db.batch(stmts);
  } catch (err) {
    // Création concurrente du même email entre la vérification et l'écriture.
    if (String(err).includes('UNIQUE')) throw fail(409, 'Un utilisateur existe déjà avec cet email');
    throw err;
  }
  return { missionId, clientId, consultantId };
}

// ---------------------------------------------------------------- Brouillons

/** Taille maximale de l'état enregistré (JSON). */
export const DRAFT_MAX_BYTES = 50_000;

interface DraftRow {
  id: string;
  title: string;
  step: number;
  data_json: string;
  updated_at: string;
}

export async function listDrafts(db: D1Database, by: User): Promise<MissionDraftSummary[]> {
  const { results } = await db
    .prepare('SELECT id, title, step, updated_at AS updatedAt FROM mission_drafts WHERE created_by = ? ORDER BY updated_at DESC')
    .bind(by.id)
    .all<MissionDraftSummary>();
  return results;
}

export async function getDraft(db: D1Database, by: User, id: string): Promise<MissionDraft> {
  const row = await db.prepare('SELECT id, title, step, data_json, updated_at FROM mission_drafts WHERE id = ? AND created_by = ?').bind(id, by.id).first<DraftRow>();
  if (!row) throw fail(404, 'Brouillon introuvable');
  return { id: row.id, title: row.title, step: row.step, data: JSON.parse(row.data_json), updatedAt: row.updated_at };
}

/** Création ou mise à jour ; l'identifiant est choisi par l'écran. Le brouillon d'un autre administrateur n'est jamais écrasé. */
export async function saveDraft(db: D1Database, by: User, id: string, d: { title: string; step: number; data: unknown }): Promise<MissionDraftSummary> {
  const json = JSON.stringify(d.data ?? null);
  if (new TextEncoder().encode(json).length > DRAFT_MAX_BYTES) throw fail(400, 'Brouillon trop volumineux');
  const updatedAt = nowIso();
  const res = await db
    .prepare(
      `INSERT INTO mission_drafts (id, created_by, title, step, data_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET title = excluded.title, step = excluded.step, data_json = excluded.data_json, updated_at = excluded.updated_at
       WHERE mission_drafts.created_by = excluded.created_by`,
    )
    .bind(id, by.id, d.title, d.step, json, updatedAt)
    .run();
  if (!res.meta.changes) throw fail(404, 'Brouillon introuvable');
  return { id, title: d.title, step: d.step, updatedAt };
}

export async function deleteDraft(db: D1Database, by: User, id: string): Promise<void> {
  const res = await db.prepare('DELETE FROM mission_drafts WHERE id = ? AND created_by = ?').bind(id, by.id).run();
  if (!res.meta.changes) throw fail(404, 'Brouillon introuvable');
}
