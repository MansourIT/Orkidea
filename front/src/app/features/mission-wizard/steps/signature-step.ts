import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { NgIcon } from '@ng-icons/core';
import { SignatureRequestForm } from '../../contracts/signature-request-form';
import { WizardStore, type SignatureMode } from '../wizard.store';

const MODES: Array<{ value: SignatureMode; title: string; detail: string }> = [
  { value: 'email', title: 'Envoyer par email au signataire du client', detail: 'Recommandé : lien personnel vers le PDF, suivi de l’ouverture, relance possible.' },
  { value: 'autre', title: 'Je l’ai transmis par un autre moyen', detail: 'Remis en main propre, via le portail achats du client…' },
];

/** Étape 6 : envoi du contrat émis au signataire du client (le salarié porté ne signe pas). */
@Component({
  selector: 'app-wizard-signature-step',
  imports: [NgIcon, SignatureRequestForm],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (store.contract(); as c) {
      <p class="alert-info flex items-start gap-2 text-sm">
        <ng-icon name="lucideInfo" size="16" class="mt-0.5 shrink-0" aria-hidden="true" />
        <span>Contrat <b>{{ c.number }}</b> émis. Signataires : {{ signers() }}.</span>
      </p>

      <div class="mt-4 flex flex-col gap-2" role="radiogroup" aria-label="Mode d’envoi">
        @for (m of modes; track m.value) {
          <button type="button" role="radio" class="choice" [attr.aria-checked]="store.signatureMode() === m.value" (click)="store.signatureMode.set(m.value)">
            <span class="min-w-0 flex-1"><span class="block font-medium text-ink">{{ m.title }}</span><span class="block text-xs text-ink-soft">{{ m.detail }}</span></span>
            @if (store.signatureMode() === m.value) { <ng-icon name="lucideCircleCheck" size="18" class="text-orchid" aria-hidden="true" /> }
          </button>
        }
      </div>

      @if (store.signatureMode() === 'email') {
        <div class="mt-5"><app-signature-request-form prefix="wz-sig" [(value)]="store.signatureRequest" [error]="store.signatureError()" /></div>
      }
    }
  `,
})
export class SignatureStep {
  protected readonly store = inject(WizardStore);
  protected readonly modes = MODES;
  protected readonly signers = computed(() => {
    const d = this.store.contract()?.data ?? {};
    const s = (k: string) => (typeof d[k] === 'string' ? (d[k] as string) : '');
    const client = [s('client.representant.nom'), s('client.raison_sociale')].filter(Boolean).join(' pour ');
    const orkidea = [s('societe.representant.nom'), s('societe.raison_sociale')].filter(Boolean).join(' pour ');
    return `${client || 'le client'}, puis ${orkidea || 'Orkidea'}`;
  });
}
