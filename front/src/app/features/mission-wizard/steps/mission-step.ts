import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { eurosInWords } from '@shared/contrats/nombres';
import type { MissionFields } from '../wizard.model';
import { toNumber } from '../wizard.model';
import { WizardStore } from '../wizard.store';

/** Étape 3 : la mission (objet, période, prix, lieu, validation des CRA). Les astreintes se règlent ensuite dans la fiche mission. */
@Component({
  selector: 'app-wizard-mission-step',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="grid gap-3 sm:grid-cols-2">
      <div class="sm:col-span-2">
        <label for="wz-m-label" class="label">Intitulé</label>
        <input id="wz-m-label" class="input" placeholder="Ex. : Factory .NET / Angular / Azure" [value]="m().label" (input)="text('label', $event)" [attr.aria-invalid]="!!err()['label']" />
        @if (err()['label']; as e) { <p class="mt-1 text-xs text-red-700">{{ e }}</p> }
      </div>
      <div class="sm:col-span-2">
        <label for="wz-m-purpose" class="label">Objet de la prestation</label>
        <textarea id="wz-m-purpose" class="input min-h-20" placeholder="Repris à l’article « Objet » du contrat" [value]="m().purpose" (input)="text('purpose', $event)"></textarea>
      </div>
      <div>
        <label for="wz-m-start" class="label">Début</label>
        <input id="wz-m-start" type="date" class="input" [value]="m().startDate" (input)="text('startDate', $event)" [attr.aria-invalid]="!!err()['startDate']" />
        @if (err()['startDate']; as e) { <p class="mt-1 text-xs text-red-700">{{ e }}</p> }
      </div>
      <div>
        <label for="wz-m-end" class="label">Fin</label>
        <input id="wz-m-end" type="date" class="input" [value]="m().endDate" [disabled]="!m().hasEndDate" (input)="text('endDate', $event)" [attr.aria-invalid]="!!err()['endDate']" />
        @if (err()['endDate']; as e) { <p class="mt-1 text-xs text-red-700">{{ e }}</p> }
        <label class="mt-1 flex items-center gap-2 text-xs text-ink-soft">
          <input id="wz-m-noend" type="checkbox" [checked]="!m().hasEndDate" (change)="store.patchMission({ hasEndDate: !$any($event.target).checked })" />
          Sans date de fin (36 mois au plus en portage salarial)
        </label>
      </div>
      <div>
        <label for="wz-m-tjm" class="label">TJM (€ HT)</label>
        <input id="wz-m-tjm" class="input tabular-nums" inputmode="decimal" [value]="m().tjm" (input)="text('tjm', $event)" [attr.aria-invalid]="!!err()['tjm']" />
        @if (err()['tjm']; as e) { <p class="mt-1 text-xs text-red-700">{{ e }}</p> }
        @else if (tjmWords()) { <p class="mt-1 text-xs text-ink-soft">{{ tjmWords() }}</p> }
      </div>
      <div>
        <label for="wz-m-pay" class="label">Délai de paiement (jours)</label>
        <input id="wz-m-pay" class="input tabular-nums" inputmode="numeric" [value]="m().paymentTermsDays" (input)="text('paymentTermsDays', $event)" [attr.aria-invalid]="!!err()['paymentTermsDays']" />
        @if (err()['paymentTermsDays']; as e) { <p class="mt-1 text-xs text-red-700">{{ e }}</p> }
        @else { <p class="mt-1 text-xs text-ink-soft">60 jours au plus (Code de commerce).</p> }
      </div>
      <div>
        <label for="wz-m-loc" class="label">Lieu</label>
        <input id="wz-m-loc" class="input" placeholder="Ex. : Paris 8e et télétravail" [value]="m().location" (input)="text('location', $event)" />
      </div>
      <div>
        <label for="wz-m-po" class="label">Bon de commande <span class="font-normal text-ink-soft">(facultatif)</span></label>
        <input id="wz-m-po" class="input" [value]="m().purchaseOrder" (input)="text('purchaseOrder', $event)" />
      </div>
    </div>

    <fieldset class="mt-5 rounded-xl border border-slate-200 p-4">
      <legend class="px-1 text-sm font-semibold text-ink">Validation des CRA</legend>
      <label class="flex items-center gap-2 text-sm">
        <input id="wz-m-cv" type="checkbox" [checked]="m().clientValidation" (change)="store.patchMission({ clientValidation: $any($event.target).checked })" />
        Le client valide chaque mois le CRA du consultant
      </label>
      @if (m().clientValidation) {
        <div class="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <label for="wz-m-vn" class="label">Valideur</label>
            <input id="wz-m-vn" class="input" [value]="m().validatorName" (input)="text('validatorName', $event)" [attr.aria-invalid]="!!err()['validatorName']" />
            @if (err()['validatorName']; as e) { <p class="mt-1 text-xs text-red-700">{{ e }}</p> }
          </div>
          <div>
            <label for="wz-m-ve" class="label">Email du valideur</label>
            <input id="wz-m-ve" type="email" class="input" [value]="m().validatorEmail" (input)="text('validatorEmail', $event)" [attr.aria-invalid]="!!err()['validatorEmail']" />
            @if (err()['validatorEmail']; as e) { <p class="mt-1 text-xs text-red-700">{{ e }}</p> }
          </div>
        </div>
      } @else {
        <p class="mt-1 text-xs text-ink-soft">Les CRA seront validés par l’administration Orkidea.</p>
      }
    </fieldset>
  `,
})
export class MissionStep {
  protected readonly store = inject(WizardStore);
  protected readonly m = computed(() => this.store.data().mission);
  protected readonly err = this.store.shownErrors;
  protected readonly tjmWords = computed(() => {
    const n = toNumber(this.m().tjm);
    return n !== null && n > 0 ? eurosInWords(n) : '';
  });

  protected text(key: keyof MissionFields, e: Event): void {
    this.store.patchMission({ [key]: (e.target as HTMLInputElement).value });
  }
}
