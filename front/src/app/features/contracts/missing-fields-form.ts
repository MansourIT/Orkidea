import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon } from '@ng-icons/core';
import { VARIABLES } from '@shared/contrats';
import { Api, apiError } from '../../core/api';
import { fieldsToFix, fixPayloads, key, missingCompanyVars, unfixableVars, type FixField } from './missing-fields';

const LABELS = new Map(VARIABLES.map((v) => [v.key, v.label]));

/**
 * Informations manquantes d'un contrat en brouillon, complétées sur place : chaque valeur est enregistrée
 * dans sa fiche (client, mission, consultant). Émet `saved` pour recharger le contrat.
 */
@Component({
  selector: 'app-missing-fields-form',
  imports: [NgIcon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="rounded-xl border border-amber/40 bg-amber-50 p-4" aria-labelledby="manquants-titre">
      <h3 id="manquants-titre" class="flex items-center gap-2 text-sm font-semibold text-ink">
        <ng-icon name="lucideCircleAlert" size="16" class="text-amber-800" aria-hidden="true" />
        {{ missing().length }} information{{ missing().length > 1 ? 's' : '' }} à compléter avant d’émettre
      </h3>

      @if (fields().length) {
        <div class="mt-3 grid gap-3 sm:grid-cols-2">
          @for (f of fields(); track k(f)) {
            <div [class.sm:col-span-2]="f.kind === 'textarea'">
              <label [for]="inputId(f)" class="label">{{ f.label }}</label>
              @if (f.kind === 'textarea') {
                <textarea [id]="inputId(f)" class="input min-h-16 bg-white" [value]="values()[k(f)] ?? ''" (input)="set(f, $event)"></textarea>
              } @else {
                <input [id]="inputId(f)" class="input bg-white" [type]="f.kind === 'number' ? 'text' : f.kind" [attr.inputmode]="f.kind === 'number' ? 'decimal' : null"
                  [value]="values()[k(f)] ?? ''" (input)="set(f, $event)" (keydown.enter)="$event.preventDefault(); save()" />
              }
            </div>
          }
        </div>
      }

      @if (companyVars().length) {
        <p class="mt-3 text-sm">
          Informations d’Orkidea : {{ labels(companyVars()) }}.
          <a class="font-medium text-orchid hover:underline" routerLink="/admin" [queryParams]="{ onglet: 'parametres' }" target="_blank">Compléter dans Paramètres ↗</a>
        </p>
      }
      @if (others().length) {
        <p class="mt-2 text-sm">Aussi : {{ labels(others()) }} (à ajuster dans le texte du contrat ou la fiche mission).</p>
      }
      @if (error(); as e) { <p class="mt-3 text-sm text-red-700" role="alert">{{ e }}</p> }

      <div class="mt-3 flex flex-wrap gap-2">
        @if (fields().length) {
          <button type="button" class="btn-primary py-1.5 text-sm" (click)="save()" [disabled]="busy()">
            <ng-icon [name]="busy() ? 'lucideLoaderCircle' : 'lucideSave'" size="14" [class.animate-spin]="busy()" aria-hidden="true" /> Enregistrer
          </button>
        }
        <button type="button" class="btn-ghost py-1.5 text-sm" (click)="saved.emit()" [disabled]="busy()"><ng-icon name="lucideRotateCcw" size="14" aria-hidden="true" /> Actualiser</button>
      </div>
    </section>
  `,
})
export class MissingFieldsForm {
  readonly missing = input.required<string[]>();
  readonly ids = input.required<{ missionId: string; clientId: string; consultantId: string }>();
  readonly saved = output<void>();

  private readonly api = inject(Api);
  protected readonly k = key;
  /** Identifiant HTML sans point (le point serait lu comme une classe par les sélecteurs). */
  protected readonly inputId = (f: FixField) => `fix-${f.target}-${f.field}`;
  protected readonly fields = computed(() => fieldsToFix(this.missing()));
  protected readonly companyVars = computed(() => missingCompanyVars(this.missing()));
  protected readonly others = computed(() => unfixableVars(this.missing()));
  protected readonly values = signal<Record<string, string>>({});
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected labels(keys: string[]): string {
    return keys.map((k) => LABELS.get(k) ?? k).join(', ');
  }

  protected set(f: FixField, e: Event): void {
    const v = (e.target as HTMLInputElement).value;
    this.values.update((m) => ({ ...m, [key(f)]: v }));
  }

  async save(): Promise<void> {
    const { payloads, error } = fixPayloads(this.fields(), this.values());
    if (error) return this.error.set(error);
    if (!Object.keys(payloads).length) return this.error.set('Renseignez au moins une information.');
    const ids = this.ids();
    this.busy.set(true);
    this.error.set(null);
    try {
      await Promise.all([
        payloads.client && this.api.updateClient(ids.clientId, payloads.client),
        payloads.mission && this.api.updateMission(ids.missionId, payloads.mission),
        payloads.consultant && this.api.updateUser(ids.consultantId, payloads.consultant),
      ]);
      this.values.set({});
      this.saved.emit();
    } catch (err) {
      const e = apiError(err);
      this.error.set(e.error + (e.details?.length ? ` (${e.details.join(' ; ')})` : ''));
    } finally {
      this.busy.set(false);
    }
  }
}
