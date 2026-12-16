import type { SignatureRequestView } from '../../../../shared/types';
import { nowIso } from '../../core/clock';

/** Accès aux demandes de signature utilisés par le cycle de vie du contrat (sans dépendance vers les services). */

/** Dernière demande de signature d'un contrat (affichée sur la fiche du contrat). */
export async function lastSignatureRequest(db: D1Database, contractId: string): Promise<SignatureRequestView | null> {
  return db
    .prepare(
      `SELECT signer_name AS signerName, signer_email AS signerEmail, status, created_at AS sentAt, expires_at AS expiresAt, opened_at AS openedAt
       FROM signature_requests WHERE contract_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1`,
    )
    .bind(contractId)
    .first<SignatureRequestView>();
}

/** À appeler dans le même lot que le changement de statut du contrat (signature déposée ou annulation). */
export function closeSignatureRequestsStmt(db: D1Database, contractId: string, status: 'SIGNE' | 'ANNULE'): D1PreparedStatement {
  return db.prepare(`UPDATE signature_requests SET status = ?, completed_at = ? WHERE contract_id = ? AND status = 'EN_ATTENTE'`).bind(status, nowIso(), contractId);
}
