import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { NgIcon } from '@ng-icons/core';
import { COMPANY_SOURCE, normalizeCompanyQuery, type CompanyLookup } from '@shared/entreprises';
import { Api, apiError } from '../../core/api';

/**
 * Recherche d'une entreprise dans les registres publics (Sirene, RNE) par nom, SIREN ou SIRET.
 * Émet l'entreprise choisie ; c'est à l'écran appelant de reporter ses informations dans sa fiche.
 */
@Component({
  selector: 'app-company-search',
  imports: [NgIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <label [for]="inputId()" class="label">Rechercher l’entreprise</label>
    <div class="relative">
      <ng-icon name="lucideSearch" size="16" class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-soft" aria-hidden="true" />
      <input [id]="inputId()" type="search" class="input pl-9" autocomplete="off" placeholder="Nom, SIREN ou SIRET"
        [value]="query()" (input)="search($any($event.target).value)" (keydown.enter)="$event.preventDefault(); $event.stopPropagation()"
        [attr.aria-describedby]="inputId() + '-aide'" [attr.aria-controls]="inputId() + '-resultats'" />
    </div>
    <p [id]="inputId() + '-aide'" class="mt-1 text-xs text-ink-soft">Remplit la fiche depuis les registres publics : {{ source }}.</p>
    <div [id]="inputId() + '-resultats'" aria-live="polite">
      @if (searching()) {
        <p class="mt-2 flex items-center gap-2 text-sm text-ink-soft"><ng-icon name="lucideLoaderCircle" size="14" class="animate-spin" aria-hidden="true" /> Recherche…</p>
      } @else if (searchError()) {
        <p class="mt-2 text-sm text-red-700">{{ searchError() }}</p>
      } @else if (results(); as list) {
        @if (list.length) {
          <ul class="mt-2 max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-white" aria-label="Entreprises trouvées">
            @for (r of list; track r.siret ?? r.siren) {
              <li>
                <button type="button" class="w-full px-3 py-2 text-left hover:bg-orchid-50 focus:bg-orchid-50 focus:outline-none" (click)="pick(r)">
                  <span class="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
                    {{ r.name }}
                    @if (!r.active) { <span class="rounded bg-red-50 px-1.5 text-[11px] font-semibold text-red-700">Fermée</span> }
                    @else if (!r.isHeadOffice) { <span class="rounded bg-slate-100 px-1.5 text-[11px] font-semibold text-slate-700">Établissement</span> }
                  </span>
                  <span class="block text-xs text-ink-soft">SIREN {{ spaced(r.siren) }} · {{ place(r) }}</span>
                </button>
              </li>
            }
          </ul>
        } @else {
          <p class="mt-2 text-sm text-ink-soft">Aucune entreprise trouvée. Les entreprises non diffusibles n’y figurent pas : saisissez la fiche à la main.</p>
        }
      }
      @if (chosen(); as p) {
        <p class="mt-2 flex items-start gap-2 text-sm" [class]="p.active ? 'text-emerald-700' : 'text-red-700'">
          <ng-icon [name]="p.active ? 'lucideCircleCheck' : 'lucideCircleAlert'" size="16" class="mt-0.5 shrink-0" aria-hidden="true" />
          @if (p.active) { Fiche complétée avec {{ p.name }}. Vérifiez avant d’enregistrer : le n° de TVA est calculé depuis le SIREN. }
          @else { {{ p.name }} est fermée au registre Sirene : vérifiez avant d’en faire un client. }
        </p>
      }
    </div>
  `,
})
export class CompanySearch {
  readonly inputId = input('cl-search');
  readonly selected = output<CompanyLookup>();

  private readonly api = inject(Api);
  protected readonly source = COMPANY_SOURCE;
  protected readonly query = signal('');
  protected readonly results = signal<CompanyLookup[] | null>(null);
  protected readonly searching = signal(false);
  protected readonly searchError = signal<string | null>(null);
  protected readonly chosen = signal<CompanyLookup | null>(null);
  private timer: ReturnType<typeof setTimeout> | undefined;
  private seq = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  protected place(r: CompanyLookup): string {
    return [r.address, r.postalCode, r.city].filter(Boolean).join(' ') || 'adresse non publiée';
  }

  protected spaced(siren: string): string {
    return siren.replace(/(\d{3})(?=\d)/g, '$1 ');
  }

  /** Recherche différée de 350 ms ; une réponse arrivée après une saisie plus récente est ignorée. */
  protected search(value: string): void {
    this.query.set(value);
    clearTimeout(this.timer);
    this.searchError.set(null);
    const q = normalizeCompanyQuery(value);
    const id = ++this.seq;
    if (q.length < 3) {
      this.results.set(null);
      this.searching.set(false);
      return;
    }
    this.searching.set(true);
    this.timer = setTimeout(async () => {
      try {
        const list = await this.api.searchCompanies(q);
        if (id === this.seq) this.results.set(list);
      } catch (err) {
        if (id === this.seq) this.searchError.set(apiError(err).error);
      } finally {
        if (id === this.seq) this.searching.set(false);
      }
    }, 350);
  }

  protected pick(r: CompanyLookup): void {
    this.chosen.set(r);
    this.results.set(null);
    this.query.set('');
    this.selected.emit(r);
  }
}
