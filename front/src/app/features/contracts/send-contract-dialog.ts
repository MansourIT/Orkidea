import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NgIcon } from '@ng-icons/core';
import type { ContractDetail, SignatureRequestInput } from '@shared/types';
import { Api, apiError } from '../../core/api';
import { SignatureRequestForm, defaultSignatureRequest, signatureRequestError } from './signature-request-form';

export interface SendContractData {
  contract: ContractDetail;
}

/** Envoi (ou relance) du contrat émis au signataire du client. Se ferme avec le contrat à jour. */
@Component({
  selector: 'app-send-contract-dialog',
  imports: [NgIcon, SignatureRequestForm],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="w-[min(94vw,34rem)] rounded-2xl bg-white p-6 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="envoi-titre" (submit)="$event.preventDefault(); send()" novalidate>
      <h2 id="envoi-titre" class="text-lg font-bold">{{ resend ? 'Relancer le client' : 'Envoyer pour signature' }}</h2>
      <p class="mt-1 text-sm text-ink-soft">Contrat {{ c.number }} · {{ c.client }}. Le salarié porté ne signe pas le contrat commercial.</p>
      <div class="mt-5"><app-signature-request-form prefix="envoi" [(value)]="request" [error]="formError()" /></div>
      @if (error()) { <p class="alert-error mt-4" role="alert">{{ error() }}</p> }
      <div class="mt-6 flex justify-end gap-2">
        <button type="button" class="btn-secondary" (click)="ref.close()">Annuler</button>
        <button type="submit" class="btn-primary" [disabled]="busy()">
          <ng-icon [name]="busy() ? 'lucideLoaderCircle' : 'lucideSend'" size="16" [class.animate-spin]="busy()" aria-hidden="true" /> {{ resend ? 'Relancer' : 'Envoyer' }}
        </button>
      </div>
    </form>
  `,
})
export class SendContractDialog {
  protected readonly c = inject<SendContractData>(DIALOG_DATA).contract;
  protected readonly ref = inject<DialogRef<ContractDetail>>(DialogRef);
  private readonly api = inject(Api);
  protected readonly resend = this.c.status === 'ENVOYE';

  /** Relance : même destinataire que le dernier envoi ; sinon celui de la fiche client. */
  protected readonly request = signal<SignatureRequestInput>(
    this.c.signature ? { signerName: this.c.signature.signerName, signerEmail: this.c.signature.signerEmail, message: null } : defaultSignatureRequest(this.c),
  );
  protected readonly formError = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  async send(): Promise<void> {
    const invalid = signatureRequestError(this.request());
    this.formError.set(invalid);
    if (invalid) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      this.ref.close(await this.api.sendContract(this.c.id, this.request()));
    } catch (err) {
      this.error.set(apiError(err).error);
    } finally {
      this.busy.set(false);
    }
  }
}
