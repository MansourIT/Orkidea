import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { NgIcon } from '@ng-icons/core';
import { frDate } from '@shared/dates';
import { clientName, consultantName } from '../wizard.model';
import { WizardStore, type AccessWhen } from '../wizard.store';

/** Étape 7 : invitation du consultant à se connecter pour saisir son CRA (maintenant, ou au dépôt du contrat signé). */
@Component({
  selector: 'app-wizard-access-step',
  imports: [NgIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (store.consultantLastLogin(); as last) {
      <p class="alert-success flex items-start gap-2 text-sm">
        <ng-icon name="lucideUserCheck" size="16" class="mt-0.5 shrink-0" aria-hidden="true" />
        <span>{{ name() }} se connecte déjà (dernière connexion le {{ day(last) }}) : aucune invitation n’est nécessaire. La mission apparaît dans son CRA.</span>
      </p>
    } @else {
      <div class="flex flex-col gap-2" role="radiogroup" aria-label="Moment de l’invitation">
        @for (o of options(); track o.value) {
          <button type="button" role="radio" class="choice" [attr.aria-checked]="store.accessWhen() === o.value" (click)="store.accessWhen.set(o.value)">
            <span class="min-w-0 flex-1"><span class="block font-medium text-ink">{{ o.title }}</span><span class="block text-xs text-ink-soft">{{ o.detail }}</span></span>
            @if (store.accessWhen() === o.value) { <ng-icon name="lucideCircleCheck" size="18" class="text-orchid" aria-hidden="true" /> }
          </button>
        }
      </div>
      <div class="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
        <p class="text-xs font-semibold tracking-wide text-ink-soft uppercase">Email envoyé à {{ email() }}</p>
        <p class="mt-2"><b>Objet :</b> Votre accès Orkidea CRA</p>
        <p class="mt-1 text-ink-soft">Bonjour {{ name() }}, votre mission {{ store.data().mission.label }} chez {{ client() }} démarre le {{ day(store.data().mission.startDate) }}. Chaque mois, vous saisirez vos jours travaillés dans votre CRA.</p>
        <p class="mt-2"><span class="inline-block rounded-md bg-orchid px-3 py-1 text-xs font-semibold text-white">Accéder à mon CRA</span></p>
        <p class="mt-2 text-xs text-ink-soft">Lien personnel valable 7 jours. Ensuite, le consultant se connecte avec son email, sans mot de passe.</p>
      </div>
    }
  `,
})
export class AccessStep {
  protected readonly store = inject(WizardStore);
  protected readonly day = (iso: string) => frDate(iso.slice(0, 10));
  protected readonly name = computed(() => consultantName(this.store.data(), this.store.ctx()));
  protected readonly email = computed(() => {
    const d = this.store.data();
    return d.consultantMode === 'existant' ? (this.store.ctx().consultants.find((u) => u.id === d.consultantId)?.email ?? '') : d.newConsultant.email;
  });
  protected readonly client = computed(() => clientName(this.store.data(), this.store.ctx()));

  protected readonly options = computed<Array<{ value: AccessWhen; title: string; detail: string }>>(() => {
    const status = this.store.contract()?.status;
    const signature =
      status === 'SIGNE'
        ? 'Le contrat est déjà signé : l’invitation partira tout de suite.'
        : status === 'ENVOYE'
          ? 'Recommandé : l’accès s’ouvre quand vous déposez le contrat signé par le client.'
          : 'L’invitation partira quand vous déposerez le contrat signé de cette mission.';
    return [
      { value: 'signature', title: 'À la signature du contrat', detail: signature },
      { value: 'maintenant', title: 'Maintenant', detail: 'Le consultant reçoit son lien tout de suite.' },
    ];
  });
}
