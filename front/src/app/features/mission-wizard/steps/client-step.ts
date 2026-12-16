import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NgIcon } from '@ng-icons/core';
import type { CompanyLookup } from '@shared/entreprises';
import { Segmented, type SegmentOption } from '../../../ui/segmented';
import { missingClientFields } from '../../admin/admin-clients';
import { clientFromCompany } from '../../admin/client-drawer';
import { CompanySearch } from '../../admin/company-search';
import type { ChoiceMode, ClientFields } from '../wizard.model';
import { WizardStore } from '../wizard.store';

const MODES: SegmentOption<ChoiceMode>[] = [
  { value: 'existant', label: 'Client existant' },
  { value: 'nouveau', label: 'Nouveau client' },
];

/** Étape 1 : client existant (recherche dans la liste) ou nouveau client (registres publics). */
@Component({
  selector: 'app-wizard-client-step',
  imports: [NgIcon, Segmented, CompanySearch],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-segmented label="Type de client" [options]="modes" [value]="d().clientMode" (valueChange)="store.set('clientMode', $event)" />

    @if (d().clientMode === 'existant') {
      <div class="mt-4">
        <label for="wz-client-filtre" class="sr-only">Filtrer les clients</label>
        <input id="wz-client-filtre" type="search" class="input" placeholder="Filtrer les clients…" autocomplete="off" [value]="filter()" (input)="filter.set($any($event.target).value)" (keydown.enter)="$event.preventDefault()" />
      </div>
      <div class="mt-3 flex max-h-[22rem] flex-col gap-2 overflow-y-auto pr-1" role="radiogroup" aria-label="Clients" [attr.aria-invalid]="!!err()['clientId']">
        @for (c of visible(); track c.id) {
          @let missing = missingFields(c);
          <button type="button" role="radio" class="choice" [attr.aria-checked]="d().clientId === c.id" (click)="store.set('clientId', c.id)">
            <span class="min-w-0 flex-1">
              <span class="block font-medium text-ink">{{ c.name }}</span>
              <span class="block text-xs text-ink-soft">{{ c.siret ? 'SIRET ' + c.siret : 'SIRET non renseigné' }}{{ c.city ? ' · ' + c.city : '' }}</span>
            </span>
            @if (missing.length) {
              <span class="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800" [title]="'Pour le contrat, manque : ' + missing.join(', ')">Fiche à compléter</span>
            }
            @if (d().clientId === c.id) { <ng-icon name="lucideCircleCheck" size="18" class="text-orchid" aria-hidden="true" /> }
          </button>
        } @empty {
          <p class="rounded-lg border border-dashed border-slate-300 p-4 text-sm text-ink-soft">
            Aucun client {{ filter() ? 'ne correspond à « ' + filter() + ' »' : 'enregistré' }}.
            <button type="button" class="font-medium text-orchid underline" (click)="store.set('clientMode', 'nouveau')">Créer un nouveau client</button>
          </p>
        }
      </div>
      @if (err()['clientId']; as m) { <p class="mt-2 text-sm text-red-700" role="alert">{{ m }}</p> }
    } @else {
      <section class="mt-4 rounded-xl border border-orchid-100 bg-orchid-50/40 p-4" aria-label="Recherche dans les registres publics">
        <app-company-search inputId="wz-search" (selected)="pick($event)" />
      </section>
      <div class="mt-4 grid gap-3 sm:grid-cols-2">
        <div class="sm:col-span-2">
          <label for="wz-cl-name" class="label">Raison sociale</label>
          <input id="wz-cl-name" class="input" autocomplete="off" [value]="c().name" (input)="patch('name', $event)" [attr.aria-invalid]="!!err()['name']" />
          @if (err()['name']; as m) { <p class="mt-1 text-xs text-red-700">{{ m }}</p> }
        </div>
        <div>
          <label for="wz-cl-siret" class="label">SIRET</label>
          <input id="wz-cl-siret" class="input" inputmode="numeric" maxlength="14" [value]="c().siret" (input)="patch('siret', $event)" [attr.aria-invalid]="!!err()['siret']" />
          @if (err()['siret']; as m) { <p class="mt-1 text-xs text-red-700">{{ m }}</p> }
        </div>
        <div>
          <label for="wz-cl-vat" class="label">N° de TVA intracommunautaire</label>
          <input id="wz-cl-vat" class="input uppercase" [value]="c().vatNumber" (input)="patch('vatNumber', $event)" [attr.aria-invalid]="!!err()['vatNumber']" />
          @if (err()['vatNumber']; as m) { <p class="mt-1 text-xs text-red-700">{{ m }}</p> }
        </div>
        <div class="sm:col-span-2"><label for="wz-cl-address" class="label">Adresse</label><input id="wz-cl-address" class="input" autocomplete="off" [value]="c().address" (input)="patch('address', $event)" /></div>
        <div><label for="wz-cl-cp" class="label">Code postal</label><input id="wz-cl-cp" class="input" maxlength="10" [value]="c().postalCode" (input)="patch('postalCode', $event)" /></div>
        <div><label for="wz-cl-city" class="label">Ville</label><input id="wz-cl-city" class="input" [value]="c().city" (input)="patch('city', $event)" /></div>
        <div><label for="wz-cl-rep" class="label">Signataire du contrat</label><input id="wz-cl-rep" class="input" placeholder="Prénom Nom" [value]="c().representativeName" (input)="patch('representativeName', $event)" /></div>
        <div><label for="wz-cl-role" class="label">Fonction</label><input id="wz-cl-role" class="input" placeholder="Ex. : Directrice des achats" [value]="c().representativeRole" (input)="patch('representativeRole', $event)" /></div>
        <div class="sm:col-span-2">
          <label for="wz-cl-email" class="label">Email pour les contrats</label>
          <input id="wz-cl-email" type="email" class="input" [value]="c().contractEmail" (input)="patch('contractEmail', $event)" [attr.aria-invalid]="!!err()['contractEmail']" />
          @if (err()['contractEmail']; as m) { <p class="mt-1 text-xs text-red-700">{{ m }}</p> }
          @else { <p class="mt-1 text-xs text-ink-soft">Le contrat sera envoyé à cette adresse. Vous pourrez compléter la fiche plus tard.</p> }
        </div>
      </div>
    }
  `,
})
export class ClientStep {
  protected readonly store = inject(WizardStore);
  protected readonly modes = MODES;
  protected readonly missingFields = missingClientFields;
  protected readonly filter = signal('');

  protected readonly d = this.store.data;
  protected readonly c = computed(() => this.d().newClient);
  protected readonly err = this.store.shownErrors;
  protected readonly visible = computed(() => {
    const q = this.filter().trim().toLowerCase();
    const list = this.store.ctx().clients;
    return q ? list.filter((c) => c.name.toLowerCase().includes(q) || (c.siret ?? '').includes(q.replace(/\s/g, ''))) : list;
  });

  protected patch(key: keyof ClientFields, e: Event): void {
    this.store.patchClient({ [key]: (e.target as HTMLInputElement).value });
  }

  protected pick(r: CompanyLookup): void {
    this.store.patchClient(clientFromCompany(r, this.c()));
  }
}
