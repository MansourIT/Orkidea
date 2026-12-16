import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { NgIcon } from '@ng-icons/core';
import type { ContractDetail, SignatureRequestInput, SignatureRequestView } from '@shared/types';

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Destinataire proposé : le signataire et l'email des contrats de la fiche client (valeurs figées à l'émission). */
export function defaultSignatureRequest(c: Pick<ContractDetail, 'data'>): SignatureRequestInput {
  const text = (k: string) => (typeof c.data[k] === 'string' ? (c.data[k] as string) : null);
  return { signerName: text('client.representant.nom'), signerEmail: text('client.email_contrats') ?? '', message: null };
}

const day = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' });

/** « Envoyé à Claire Martin (c.martin@…) le 27/11/2026 · ouvert le 28/11/2026 ». */
export function signatureStatusText(s: SignatureRequestView): string {
  const who = s.signerName ? `${s.signerName} (${s.signerEmail})` : s.signerEmail;
  const seen = s.openedAt ? `ouvert par le client le ${day(s.openedAt)}` : 'pas encore ouvert par le client';
  return `Envoyé à ${who} le ${day(s.sentAt)} · ${s.status === 'EN_ATTENTE' ? seen : s.status === 'SIGNE' ? 'signé' : 'clos'}`;
}

/** Erreur de saisie, ou null si l'envoi est possible. */
export function signatureRequestError(r: SignatureRequestInput): string | null {
  return EMAIL.test(r.signerEmail.trim()) ? null : 'Indiquez l’email du signataire du client.';
}

/** Saisie du signataire du client (nom, email, message). Utilisé par l'assistant et par la fiche du contrat. */
@Component({
  selector: 'app-signature-request-form',
  imports: [NgIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="grid gap-3 sm:grid-cols-2">
      <div>
        <label [for]="prefix() + '-name'" class="label">Signataire du client</label>
        <input [id]="prefix() + '-name'" class="input" placeholder="Prénom Nom" [value]="value().signerName ?? ''" (input)="patch({ signerName: text($event) || null })" />
      </div>
      <div>
        <label [for]="prefix() + '-email'" class="label">Email</label>
        <input [id]="prefix() + '-email'" type="email" class="input" [value]="value().signerEmail" (input)="patch({ signerEmail: text($event) })" [attr.aria-invalid]="!!error()" />
        @if (error(); as e) { <p class="mt-1 text-xs text-red-700">{{ e }}</p> }
      </div>
      <div class="sm:col-span-2">
        <label [for]="prefix() + '-message'" class="label">Message <span class="font-normal text-ink-soft">(facultatif)</span></label>
        <textarea [id]="prefix() + '-message'" class="input min-h-20" placeholder="Ajouté en tête de l’email" [value]="value().message ?? ''" (input)="patch({ message: text($event) || null })"></textarea>
      </div>
    </div>
    <p class="mt-3 flex items-start gap-2 text-xs text-ink-soft">
      <ng-icon name="lucideInfo" size="14" class="mt-0.5 shrink-0" aria-hidden="true" />
      Le client reçoit un lien personnel vers le PDF (valable 30 jours), le signe et vous le renvoie en répondant à l’email.
      Vous déposez ensuite la version signée. Une relance remplace le lien précédent.
    </p>
  `,
})
export class SignatureRequestForm {
  readonly value = model.required<SignatureRequestInput>();
  readonly error = input<string | null>(null);
  /** Préfixe des identifiants de champs (plusieurs formulaires sur une page). */
  readonly prefix = input('sig');

  protected text(e: Event): string {
    return (e.target as HTMLInputElement).value.trim();
  }

  protected patch(p: Partial<SignatureRequestInput>): void {
    this.value.update((v) => ({ ...v, ...p }));
  }
}
