import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon } from '@ng-icons/core';
import { addMonths, monthOf, todayInParis } from '@shared/dates';
import { LOAD_LABELS, capacityCell, isValidDays, loadLevel, type CapacityRow, type CapacityView, type LoadLevel } from '@shared/plan-de-charge';
import { Api, apiError } from '../../core/api';

const MONTH_SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const LEVEL_CLASSES: Record<LoadLevel, { cell: string; bar: string }> = {
  LIBRE: { cell: 'bg-emerald-50 text-emerald-900', bar: 'bg-emerald-600' },
  PARTIEL: { cell: 'bg-sky-50 text-sky-900', bar: 'bg-sky-600' },
  PLEIN: { cell: 'bg-orchid-50 text-orchid-700', bar: 'bg-orchid' },
  SURCHARGE: { cell: 'bg-red-50 text-red-900', bar: 'bg-red-600' },
};
const fmt = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',');

/** Plan de charge : consultants × mois. Capacité = jours ouvrés − absences des CRA ; prévu saisi par projet ; réel des CRA. */
@Component({
  selector: 'app-project-capacity',
  imports: [NgIcon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="mb-4 flex flex-wrap items-center gap-2">
      <div class="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
        <button type="button" class="btn-ghost p-1.5" (click)="shift(-1)" aria-label="Période précédente"><ng-icon name="lucideChevronLeft" size="16" /></button>
        <span class="min-w-40 px-1 text-center text-sm font-semibold">{{ periodLabel() }}</span>
        <button type="button" class="btn-ghost p-1.5" (click)="shift(1)" aria-label="Période suivante"><ng-icon name="lucideChevronRight" size="16" /></button>
      </div>
      <button type="button" class="btn-ghost px-2.5 py-1.5 text-sm" (click)="setFrom(thisMonth)">Aujourd’hui</button>
      <div role="group" aria-label="Durée affichée" class="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
        @for (n of spans; track n) {
          <button type="button" [class]="seg(count() === n)" [attr.aria-pressed]="count() === n" (click)="setCount(n)">{{ n }} mois</button>
        }
      </div>
      <p class="ml-auto text-xs text-ink-soft">Capacité = jours ouvrés − absences saisies dans les CRA. Réel = CRA soumis, validés ou clôturés.</p>
    </div>

    @if (error()) { <div class="alert-error mb-3" role="alert">{{ error() }}</div> }

    @if (!view()) {
      <p class="card flex items-center gap-2 p-8 text-sm text-ink-soft" role="status"><ng-icon name="lucideLoaderCircle" size="16" class="animate-spin" aria-hidden="true" /> Chargement…</p>
    } @else {
      @let v = view()!;
      <div class="card overflow-x-auto">
        <table class="w-full min-w-[48rem] border-separate border-spacing-0 text-sm">
          <thead>
            <tr class="text-left text-xs text-ink-soft">
              <th scope="col" class="sticky left-0 z-10 w-56 border-b border-slate-200 bg-slate-50 px-4 py-2.5 font-medium">Consultant</th>
              @for (m of v.months; track m.month) {
                <th scope="col" class="border-b border-slate-200 bg-slate-50 px-2 py-2.5 text-center font-medium" [class.text-red-800]="m.month === thisMonth">
                  <span class="block font-semibold">{{ monthLabel(m.month) }}</span><span class="block font-normal">{{ m.workingDays }} j ouvrés</span>
                </th>
              }
            </tr>
          </thead>
          <tbody>
            @for (c of grid(); track c.id) {
              <tr>
                <th scope="row" class="sticky left-0 z-10 border-b border-slate-100 bg-white px-4 py-2 text-left font-normal">
                  <button type="button" class="flex items-center gap-1.5 text-left font-semibold text-ink" [attr.aria-expanded]="open().has(c.id)" (click)="toggle(c.id)">
                    <ng-icon name="lucideChevronRight" size="14" class="shrink-0 text-orchid transition-transform" [class.rotate-90]="open().has(c.id)" aria-hidden="true" />{{ c.name }}
                  </button>
                  <span class="block pl-5 text-xs text-ink-soft">{{ c.rows.length }} projet{{ c.rows.length > 1 ? 's' : '' }}</span>
                </th>
                @for (cell of c.cells; track cell.month) {
                  <td class="border-b border-slate-100 px-1.5 py-1.5">
                    <div class="rounded-lg px-2 py-1.5 text-center" [class]="levels[cell.level].cell" [title]="cell.title">
                      <span class="block text-xs font-semibold">{{ fmt(cell.planned) }} / {{ fmt(cell.capacity) }} j</span>
                      <span class="mt-1 block h-1 overflow-hidden rounded-full bg-white/70"><span class="block h-full" [class]="levels[cell.level].bar" [style.width.%]="min(cell.pct)"></span></span>
                      @if (cell.past) { <span class="mt-0.5 block text-[11px]">réel {{ fmt(cell.real) }} j</span> }
                      <span class="sr-only">{{ cell.title }}</span>
                    </div>
                  </td>
                }
              </tr>
              @if (open().has(c.id)) {
                @for (r of c.rows; track r.projectId) {
                  <tr class="bg-orchid-50/40">
                    <th scope="row" class="sticky left-0 z-10 border-b border-slate-100 bg-orchid-50 py-1.5 pr-3 pl-10 text-left text-xs font-medium">
                      <a [routerLink]="['/admin/projets', r.projectId]" class="text-orchid-700 hover:underline">{{ r.project }}</a>
                    </th>
                    @for (m of v.months; track m.month) {
                      <td class="border-b border-slate-100 px-1.5 py-1 text-center">
                        <input
                          type="number" min="0" max="31" step="0.5" inputmode="decimal"
                          class="input w-full px-1.5 py-1 text-center text-xs"
                          [value]="r.planned[m.month] ?? ''"
                          placeholder="0"
                          [attr.aria-label]="'Jours prévus : ' + c.name + ', ' + r.project + ', ' + monthLabel(m.month, true)"
                          (change)="save(c.id, r.projectId, m.month, $any($event.target))"
                        />
                        @if (r.real[m.month]) { <span class="block text-[10px] text-ink-soft">réel {{ fmt(r.real[m.month]) }}</span> }
                      </td>
                    }
                  </tr>
                }
                <tr class="bg-orchid-50/40">
                  <td class="sticky left-0 z-10 border-b border-slate-100 bg-orchid-50 py-2 pr-3 pl-10" [attr.colspan]="1">
                    <label class="sr-only" [attr.for]="'affecter-' + c.id">Affecter {{ c.name }} à un projet</label>
                    <select [id]="'affecter-' + c.id" class="input py-1 text-xs" (change)="assign(c.id, $any($event.target))">
                      <option value="">+ Affecter à un projet…</option>
                      @for (p of available(c.id); track p.id) { <option [value]="p.id">{{ p.name }}</option> }
                    </select>
                  </td>
                  <td class="border-b border-slate-100" [attr.colspan]="v.months.length"></td>
                </tr>
              }
            } @empty {
              <tr><td [attr.colspan]="v.months.length + 1" class="px-4 py-10 text-center text-ink-soft">Aucun consultant actif.</td></tr>
            }
          </tbody>
          <tfoot>
            <tr class="text-xs">
              <th scope="row" class="sticky left-0 z-10 bg-slate-50 px-4 py-2.5 text-left font-semibold">Total équipe</th>
              @for (t of totals(); track t.month) {
                <td class="bg-slate-50 px-2 py-2.5 text-center font-semibold" [class.text-red-800]="t.over">{{ fmt(t.planned) }} / {{ fmt(t.capacity) }} j</td>
              }
            </tr>
          </tfoot>
        </table>
      </div>

      <div class="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-soft">
        @for (l of legend; track l.level) {
          <span class="flex items-center gap-1.5"><span class="h-3 w-5 rounded" [class]="levels[l.level].cell + ' ring-1 ring-inset ring-black/5'"></span>{{ l.label }}</span>
        }
        <span>Cliquez sur un consultant pour saisir ses jours prévus par projet (0 retire l’affectation).</span>
      </div>
    }
  `,
})
export class ProjectCapacity implements OnInit {
  private readonly api = inject(Api);
  protected readonly thisMonth = monthOf(todayInParis());
  protected readonly spans = [3, 6, 12];
  protected readonly levels = LEVEL_CLASSES;
  protected readonly legend = (['LIBRE', 'PARTIEL', 'PLEIN', 'SURCHARGE'] as LoadLevel[]).map((level) => ({
    level,
    label: `${LOAD_LABELS[level]} (${{ LIBRE: '< 50 %', PARTIEL: '50–89 %', PLEIN: '90–100 %', SURCHARGE: '> 100 %' }[level]})`,
  }));
  protected readonly fmt = fmt;
  protected readonly min = (n: number) => Math.min(100, n);

  protected readonly view = signal<CapacityView | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly from = signal(addMonths(this.thisMonth, -1));
  protected readonly count = signal(6);
  protected readonly open = signal<Set<string>>(new Set());
  /** Projets ajoutés à la main à un consultant, avant toute saisie. */
  private readonly extra = signal<Record<string, { projectId: string; project: string }[]>>({});

  protected readonly periodLabel = computed(() => `${this.monthLabel(this.from(), true)} → ${this.monthLabel(addMonths(this.from(), this.count() - 1), true)}`);

  protected readonly grid = computed(() => {
    const v = this.view();
    if (!v) return [];
    return v.consultants.map((c) => {
      const extra = (this.extra()[c.id] ?? []).filter((e) => !c.rows.some((r) => r.projectId === e.projectId));
      const rows: CapacityRow[] = [...c.rows, ...extra.map((e) => ({ ...e, status: '', planned: {}, real: {} }))];
      return {
        ...c,
        rows,
        cells: v.months.map((m) => {
          const cell = capacityCell(c, m.month, m.workingDays);
          return {
            month: m.month,
            ...cell,
            past: m.month <= this.thisMonth,
            title: `${c.name}, ${this.monthLabel(m.month, true)} : ${fmt(cell.planned)} j prévus pour ${fmt(cell.capacity)} j disponibles (${LOAD_LABELS[cell.level].toLowerCase()})${m.month <= this.thisMonth ? `, ${fmt(cell.real)} j réels` : ''}`,
          };
        }),
      };
    });
  });

  protected readonly totals = computed(() => {
    const v = this.view();
    if (!v) return [];
    return v.months.map((m) => {
      const cells = v.consultants.map((c) => capacityCell(c, m.month, m.workingDays));
      const planned = cells.reduce((n, c) => n + c.planned, 0);
      const capacity = cells.reduce((n, c) => n + c.capacity, 0);
      return { month: m.month, planned, capacity, over: loadLevel(planned, capacity) === 'SURCHARGE' };
    });
  });

  ngOnInit(): void {
    void this.load();
  }

  private async load(): Promise<void> {
    this.error.set(null);
    try {
      this.view.set(await this.api.capacity(this.from(), this.count()));
    } catch (err) {
      this.error.set(apiError(err).error);
      this.view.set({ months: [], consultants: [], projects: [] });
    }
  }

  protected monthLabel(month: string, withYear = false): string {
    const m = MONTH_SHORT[Number(month.slice(5)) - 1];
    return withYear ? `${m} ${month.slice(0, 4)}` : month.endsWith('-01') ? `${m} ${month.slice(2, 4)}` : m;
  }

  protected seg(on: boolean): string {
    const base = 'rounded-md px-2.5 py-1 text-sm font-medium transition-colors';
    return on ? `${base} bg-white text-orchid-700 shadow-sm` : `${base} text-ink-soft hover:text-ink`;
  }

  protected setFrom(month: string): void {
    this.from.set(month);
    void this.load();
  }

  protected setCount(n: number): void {
    this.count.set(n);
    void this.load();
  }

  protected shift(n: number): void {
    this.setFrom(addMonths(this.from(), n * this.count()));
  }

  protected toggle(id: string): void {
    this.open.update((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  protected available(userId: string): { id: string; name: string }[] {
    const taken = new Set(this.grid().find((c) => c.id === userId)?.rows.map((r) => r.projectId));
    return (this.view()?.projects ?? []).filter((p) => !taken.has(p.id));
  }

  protected assign(userId: string, select: HTMLSelectElement): void {
    const p = this.view()?.projects.find((x) => x.id === select.value);
    select.value = '';
    if (!p) return;
    this.extra.update((e) => ({ ...e, [userId]: [...(e[userId] ?? []), { projectId: p.id, project: p.name }] }));
  }

  /** Enregistre une cellule ; met à jour la grille localement (0 ou vide retire la valeur). */
  protected async save(userId: string, projectId: string, month: string, input: HTMLInputElement): Promise<void> {
    const days = input.value.trim() === '' ? 0 : Number(input.value.replace(',', '.'));
    if (!isValidDays(days)) {
      this.error.set('Jours invalides : de 0 à 31, par demi-journée.');
      return;
    }
    this.error.set(null);
    const project = this.grid().find((c) => c.id === userId)?.rows.find((r) => r.projectId === projectId)?.project ?? '';
    try {
      await this.api.setCapacity({ projectId, userId, month, days });
      this.view.update((v) => {
        if (!v) return v;
        return {
          ...v,
          consultants: v.consultants.map((c) => {
            if (c.id !== userId) return c;
            const exists = c.rows.some((r) => r.projectId === projectId);
            const rows: CapacityRow[] = exists ? c.rows : [...c.rows, { projectId, project, status: '', planned: {}, real: {} }];
            return {
              ...c,
              rows: rows.map((r) => {
                if (r.projectId !== projectId) return r;
                const planned = { ...r.planned };
                if (days) planned[month] = days;
                else delete planned[month];
                return { ...r, planned };
              }),
            };
          }),
        };
      });
    } catch (err) {
      this.error.set(apiError(err).error);
    }
  }
}
