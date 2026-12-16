import { frDate } from '../../../../shared/dates';
import { button, escapeHtml, layout, type Mail } from '../../core/mail';

/**
 * Port de signature : comment le contrat commercial est soumis au signataire du client.
 * Un mode = un adaptateur. Seul « manuel » existe aujourd'hui ; une signature électronique en ligne
 * ou un fournisseur externe s'ajouteront ici sans toucher au cycle de vie du contrat.
 */
export type SignatureProviderId = 'manuel';

export interface SignatureRequestContext {
  contract: { number: string; missionLabel: string; client: string; consultant: string };
  signer: { name: string | null; email: string };
  message: string | null;
  /** Lien personnel du signataire vers le PDF émis. */
  link: string;
  expiresOn: string;
  sender: { name: string; email: string };
  companyName: string;
}

export interface SignatureProvider {
  readonly id: SignatureProviderId;
  /** Courriel envoyé au signataire du client. */
  requestMail(ctx: SignatureRequestContext): Mail;
}

/** Mode manuel : le client télécharge le PDF, le signe et le renvoie ; Orkidea dépose ensuite la version signée. */
export const manualSignature: SignatureProvider = {
  id: 'manuel',
  requestMail(ctx) {
    const { contract: k, signer } = ctx;
    const note = ctx.message ? `<p style="border-left:3px solid #E8A33D;padding-left:12px">${escapeHtml(ctx.message).replace(/\n/g, '<br>')}</p>` : '';
    return {
      to: signer.email,
      toName: signer.name ?? undefined,
      replyTo: { email: ctx.sender.email, name: ctx.sender.name },
      subject: `Contrat ${k.number} à signer – ${k.missionLabel}`,
      html: layout(
        'Contrat de prestation à signer',
        `<p>Bonjour${signer.name ? ' ' + escapeHtml(signer.name) : ''},</p>
         <p>Vous trouverez ci-dessous le contrat commercial <b>${escapeHtml(k.number)}</b> entre ${escapeHtml(k.client)} et ${escapeHtml(ctx.companyName)},
            pour la mission <b>${escapeHtml(k.missionLabel)}</b> réalisée par ${escapeHtml(k.consultant)}.</p>
         ${note}
         ${button(ctx.link, 'Télécharger le contrat (PDF)')}
         <p>Merci de le signer et de nous le retourner en répondant à ce message. ${escapeHtml(ctx.companyName)} le contresignera à réception.</p>
         <p style="font-size:12px;color:#888">Lien personnel valable jusqu’au ${frDate(ctx.expiresOn)}.</p>`,
      ),
    };
  },
};

const PROVIDERS: Record<SignatureProviderId, SignatureProvider> = { manuel: manualSignature };

export function signatureProvider(id: SignatureProviderId = 'manuel'): SignatureProvider {
  return PROVIDERS[id];
}
