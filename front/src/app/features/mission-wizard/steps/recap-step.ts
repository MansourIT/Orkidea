import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { NgIcon } from '@ng-icons/core';
import { formatEuros } from '@shared/contrats/nombres';
import { clientName, consultantName, toNumber } from '../wizard.model';
import { WizardStore } from '../wizard.store';

/** Étape 4 : récapitulatif ; chaque carte renvoie à son étape. */
@Component({
  selector: 'app-wizard-recap-step',
  imports: [NgIcon, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="grid gap-3 sm:grid-cols-2">
      <section class="rounded-xl border border-slate-200 p-4" aria-labelledby="recap-client">
        <div class="flex items-center justify-between gap-2">
          <h3 id="recap-client" class="text-xs font-semibold tracking-wide text-ink-soft uppercase">Client</h3>
          <button type="button" class="text-xs font-medium text-orchid hover:underline" (click)="store.goTo(0)">Modifier</button>
        </div>
        <p class="mt-1 font-semibold text-ink">{{ client() }}</p>
        <p class="text-sm text-ink-soft">{{ d().clientMode === 'nouveau' ? 'Nouveau client, créé avec la mission' : 'Client existant' }}</p>
      </section>

      <section class="rounded-xl border border-slate-200 p-4" aria-labelledby="recap-consultant">
        <div class="flex items-center justify-between gap-2">
          <h3 id="recap-consultant" class="text-xs font-semibold tracking-wide text-ink-soft uppercase">Consultant</h3>
          <button type="button" class="text-xs font-medium text-orchid hover:underline" (click)="store.goTo(1)">Modifier</button>
        </div>
        <p class="mt-1 font-semibold text-ink">{{ consultant() }}</p>
        <p class="text-sm text-ink-soft">{{ d().consultantMode === 'nouveau' ? 'Nouveau compte : ' + d().newConsultant.email : 'Consultant existant' }}</p>
      </section>

      <section class="rounded-xl border border-slate-200 p-4 sm:col-span-2" aria-labelledby="recap-mission">
        <div class="flex items-center justify-between gap-2">
          <h3 id="recap-mission" class="text-xs font-semibold tracking-wide text-ink-soft uppercase">Mission</h3>
          <button type="button" class="text-xs font-medium text-orchid hover:underline" (click)="store.goTo(2)">Modifier</button>
        </div>
        <p class="mt-1 font-semibold text-ink">{{ m().label }}</p>
        <dl class="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          <div class="flex justify-between gap-2"><dt class="text-ink-soft">Période</dt>
            <dd class="tabular-nums">{{ m().startDate | date: 'dd/MM/yyyy' }} → {{ m().hasEndDate ? (m().endDate | date: 'dd/MM/yyyy') : 'sans date de fin' }}</dd></div>
          <div class="flex justify-between gap-2"><dt class="text-ink-soft">TJM</dt><dd class="tabular-nums">{{ tjm() }}</dd></div>
          <div class="flex justify-between gap-2"><dt class="text-ink-soft">Lieu</dt><dd>{{ m().location || '—' }}</dd></div>
          <div class="flex justify-between gap-2"><dt class="text-ink-soft">Paiement</dt><dd>{{ m().paymentTermsDays ? m().paymentTermsDays + ' jours' : '—' }}</dd></div>
          <div class="flex justify-between gap-2 sm:col-span-2"><dt class="text-ink-soft">Validation des CRA</dt>
            <dd>{{ m().clientValidation ? m().validatorName + ' (' + m().validatorEmail + ')' : 'Administration Orkidea' }}</dd></div>
        </dl>
      </section>
    </div>

    @if (contractGaps().length) {
      <div class="alert-warning mt-4 flex items-start gap-2 text-sm">
        <ng-icon name="lucideCircleAlert" size="16" class="mt-0.5 shrink-0" aria-hidden="true" />
        <span>Vous pouvez créer la mission. Pour émettre le contrat ensuite, il faudra compléter : {{ contractGaps().join(', ') }}.</span>
      </div>
    } @else {
      <div class="alert-success mt-4 flex items-start gap-2 text-sm">
        <ng-icon name="lucideCircleCheck" size="16" class="mt-0.5 shrink-0" aria-hidden="true" />
        <span>Les informations de la mission nécessaires au contrat sont renseignées.</span>
      </div>
    }
  `,
})
export class RecapStep {
  protected readonly store = inject(WizardStore);
  protected readonly d = this.store.data;
  protected readonly m = computed(() => this.d().mission);
  protected readonly client = computed(() => clientName(this.d(), this.store.ctx()));
  protected readonly consultant = computed(() => consultantName(this.d(), this.store.ctx()));
  protected readonly tjm = computed(() => {
    const n = toNumber(this.m().tjm);
    return n === null ? '—' : `${formatEuros(n)} € HT / jour`;
  });
  /** Champs de la mission repris dans le contrat (mêmes règles que le contrôle « données manquantes »). */
  protected readonly contractGaps = computed(() => {
    const m = this.m();
    const out: string[] = [];
    if (!m.purpose.trim()) out.push('l’objet');
    if (!m.location.trim()) out.push('le lieu');
    if (toNumber(m.tjm) === null) out.push('le TJM');
    if (toNumber(m.paymentTermsDays) === null) out.push('le délai de paiement');
    return out;
  });
}
