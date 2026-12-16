import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NgIcon } from '@ng-icons/core';
import { Segmented, type SegmentOption } from '../../../ui/segmented';
import type { ChoiceMode, ConsultantFields } from '../wizard.model';
import { WizardStore } from '../wizard.store';

const MODES: SegmentOption<ChoiceMode>[] = [
  { value: 'existant', label: 'Consultant existant' },
  { value: 'nouveau', label: 'Nouveau consultant' },
];

/** Initiales pour la pastille (« Jean Dupont » → « JD »). */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
}

/** Étape 2 : consultant porté existant ou nouveau compte (l'invitation viendra au lot « Accès »). */
@Component({
  selector: 'app-wizard-consultant-step',
  imports: [NgIcon, Segmented],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-segmented label="Type de consultant" [options]="modes" [value]="d().consultantMode" (valueChange)="store.set('consultantMode', $event)" />

    @if (d().consultantMode === 'existant') {
      <div class="mt-4">
        <label for="wz-cs-filtre" class="sr-only">Filtrer les consultants</label>
        <input id="wz-cs-filtre" type="search" class="input" placeholder="Filtrer les consultants…" autocomplete="off" [value]="filter()" (input)="filter.set($any($event.target).value)" (keydown.enter)="$event.preventDefault()" />
      </div>
      <div class="mt-3 flex max-h-[22rem] flex-col gap-2 overflow-y-auto pr-1" role="radiogroup" aria-label="Consultants">
        @for (u of visible(); track u.id) {
          <button type="button" role="radio" class="choice" [attr.aria-checked]="d().consultantId === u.id" (click)="store.set('consultantId', u.id)">
            <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-orchid-100 text-xs font-bold text-orchid-700" aria-hidden="true">{{ initials(u.name) }}</span>
            <span class="min-w-0 flex-1">
              <span class="block font-medium text-ink">{{ u.name }}</span>
              <span class="block truncate text-xs text-ink-soft">{{ u.qualification ?? 'Qualification non renseignée' }} · {{ u.email }}</span>
            </span>
            @if (d().consultantId === u.id) { <ng-icon name="lucideCircleCheck" size="18" class="text-orchid" aria-hidden="true" /> }
          </button>
        } @empty {
          <p class="rounded-lg border border-dashed border-slate-300 p-4 text-sm text-ink-soft">
            Aucun consultant {{ filter() ? 'ne correspond à « ' + filter() + ' »' : 'actif' }}.
            <button type="button" class="font-medium text-orchid underline" (click)="store.set('consultantMode', 'nouveau')">Ajouter un consultant</button>
          </p>
        }
      </div>
      @if (err()['consultantId']; as m) { <p class="mt-2 text-sm text-red-700" role="alert">{{ m }}</p> }
    } @else {
      <div class="mt-4 grid gap-3 sm:grid-cols-2">
        <div>
          <label for="wz-cs-name" class="label">Nom complet</label>
          <input id="wz-cs-name" class="input" autocomplete="off" [value]="c().name" (input)="patch('name', $event)" [attr.aria-invalid]="!!err()['name']" />
          @if (err()['name']; as m) { <p class="mt-1 text-xs text-red-700">{{ m }}</p> }
        </div>
        <div>
          <label for="wz-cs-email" class="label">Email</label>
          <input id="wz-cs-email" type="email" class="input" autocomplete="off" [value]="c().email" (input)="patch('email', $event)" [attr.aria-invalid]="!!err()['email']" />
          @if (err()['email']; as m) { <p class="mt-1 text-xs text-red-700">{{ m }}</p> }
        </div>
        <div class="sm:col-span-2">
          <label for="wz-cs-qualif" class="label">Qualification</label>
          <input id="wz-cs-qualif" class="input" placeholder="Ex. : Développeur fullstack .NET / Angular" [value]="c().qualification" (input)="patch('qualification', $event)" />
          <p class="mt-1 text-xs text-ink-soft">Reprise dans le contrat commercial.</p>
        </div>
      </div>
      <div class="alert-info mt-4 flex items-start gap-2 text-sm">
        <ng-icon name="lucideInfo" size="16" class="mt-0.5 shrink-0" aria-hidden="true" />
        <span>Le compte est créé avec la mission. Le consultant ne signe pas le contrat commercial : il reçoit seulement son accès pour saisir son CRA.</span>
      </div>
    }
  `,
})
export class ConsultantStep {
  protected readonly store = inject(WizardStore);
  protected readonly modes = MODES;
  protected readonly initials = initials;
  protected readonly filter = signal('');

  protected readonly d = this.store.data;
  protected readonly c = computed(() => this.d().newConsultant);
  protected readonly err = this.store.shownErrors;
  protected readonly visible = computed(() => {
    const q = this.filter().trim().toLowerCase();
    const list = this.store.ctx().consultants;
    return q ? list.filter((u) => `${u.name} ${u.email} ${u.qualification ?? ''}`.toLowerCase().includes(q)) : list;
  });

  protected patch(key: keyof ConsultantFields, e: Event): void {
    this.store.patchConsultant({ [key]: (e.target as HTMLInputElement).value });
  }
}
