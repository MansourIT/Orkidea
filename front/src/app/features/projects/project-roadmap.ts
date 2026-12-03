import { ChangeDetectionStrategy, Component, ElementRef, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon } from '@ng-icons/core';
import { addMonths, frDate, monthOf, todayInParis } from '@shared/dates';
import { barGeometry, datePos, dependencyConflicts, shiftDates, timelineWindow, type RoadmapProject } from '@shared/feuille-de-route';
import { PROJECT_KIND_LABELS, PROJECT_STATUS_LABELS } from '@shared/projets';
import { Api, apiError } from '../../core/api';

type GroupBy = 'client' | 'lead' | 'status';
interface Drag { id: string; mode: 'move' | 'resize'; x: number; days: number; moved: boolean }

const MONTH_SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

/**
 * Feuille de route multi-projets : frise par mois, jalons, dépendances, ligne « aujourd'hui ».
 * Glisser une barre la décale, tirer son bord droit change la fin ; au clavier : ← → (une semaine), Maj+← → (fin).
 */
@Component({
  selector: 'app-project-roadmap',
  imports: [NgIcon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="mb-4 flex flex-wrap items-center gap-2 print:hidden">
      <div class="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
        <button type="button" class="btn-ghost p-1.5" (click)="shift(-1)" aria-label="Période précédente"><ng-icon name="lucideChevronLeft" size="16" /></button>
        <span class="min-w-40 px-1 text-center text-sm font-semibold">{{ periodLabel() }}</span>
        <button type="button" class="btn-ghost p-1.5" (click)="shift(1)" aria-label="Période suivante"><ng-icon name="lucideChevronRight" size="16" /></button>
      </div>
      <button type="button" class="btn-ghost px-2.5 py-1.5 text-sm" (click)="from.set(defaultFrom)">Aujourd’hui</button>
      <div role="group" aria-label="Durée affichée" class="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
        @for (n of spans; track n) {
          <button type="button" [class]="seg(months() === n)" [attr.aria-pressed]="months() === n" (click)="months.set(n)">{{ n }} mois</button>
        }
      </div>
      <label class="flex items-center gap-2 text-sm">
        <span class="text-ink-soft">Regrouper par</span>
        <select class="input w-auto py-1.5" [value]="group()" (change)="group.set($any($event.target).value)">
          <option value="client">Client</option><option value="lead">Chef de projet</option><option value="status">Statut</option>
        </select>
      </label>
      <label class="flex items-center gap-2 text-sm"><input type="checkbox" class="h-4 w-4 accent-orchid" [checked]="hideClosed()" (change)="hideClosed.set(!hideClosed())" /> Masquer les projets clos</label>
      <button type="button" class="btn-secondary ml-auto py-1.5 text-sm" (click)="print()"><ng-icon name="lucidePrinter" size="16" aria-hidden="true" /> Imprimer pour le comité</button>
    </div>
    <p class="mb-2 hidden text-sm print:block">{{ periodLabel() }} · édité le {{ date(today) }}</p>

    @if (error()) { <div class="alert-error mb-3" role="alert">{{ error() }}</div> }

    @if (!projects()) {
      <p class="card flex items-center gap-2 p-8 text-sm text-ink-soft" role="status"><ng-icon name="lucideLoaderCircle" size="16" class="animate-spin" aria-hidden="true" /> Chargement…</p>
    } @else {
      <div class="card overflow-x-auto p-4 print:overflow-visible print:border-0 print:p-0 print:shadow-none">
        <div class="min-w-[56rem] print:min-w-0">
          <div class="grid grid-cols-[13rem_minmax(0,1fr)] gap-3">
            <span class="self-end pb-1.5 text-xs font-semibold text-ink-soft">{{ visibleCount() }} projet{{ visibleCount() > 1 ? 's' : '' }}</span>
            <div class="relative h-7 border-b border-slate-200" aria-hidden="true">
              @for (m of win().months; track m.month) {
                <span class="absolute top-0 truncate border-l border-slate-200 pl-1 text-xs font-semibold" [class]="m.month === thisMonth ? 'text-red-800' : 'text-ink-soft'" [style.left.%]="m.left" [style.width.%]="m.width">{{ monthLabel(m.month) }}</span>
              }
            </div>
          </div>

          @for (g of groups(); track g.name) {
            <div class="mt-3">
              <h3 class="mb-1 text-[11px] font-semibold tracking-wide text-ink-soft uppercase">{{ g.name }}</h3>
              @for (r of g.rows; track r.p.id) {
                <div class="grid min-h-11 grid-cols-[13rem_minmax(0,1fr)] items-center gap-3">
                  <div class="min-w-0">
                    <a [routerLink]="['/admin/projets', r.p.id]" class="block truncate text-sm font-semibold text-ink hover:text-orchid hover:underline">{{ r.p.name }}</a>
                    <span class="block truncate text-xs text-ink-soft">{{ r.sub }}</span>
                  </div>
                  <div #track class="relative h-10">
                    @for (m of win().months; track m.month) { <span class="absolute top-0 bottom-0 border-l border-slate-100" [style.left.%]="m.left" aria-hidden="true"></span> }
                    @if (todayPos() !== null) { <span class="absolute top-0 bottom-0 z-10 w-0.5 bg-red-700" [style.left.%]="todayPos()" aria-hidden="true"></span> }
                    @if (r.bar; as b) {
                      <button
                        type="button"
                        class="group absolute top-1.5 flex h-7 touch-none items-center overflow-hidden rounded-md border-2 px-2 text-left text-xs font-semibold text-ink select-none focus-visible:ring-2 focus-visible:ring-orchid-500"
                        [class]="barClass(r)"
                        [style.left.%]="b.left"
                        [style.width.%]="b.width"
                        [attr.aria-label]="r.aria"
                        [attr.aria-pressed]="selected() === r.p.id"
                        [title]="r.title"
                        (pointerdown)="startDrag($event, r.p, 'move')"
                        (pointermove)="moveDrag($event, track)"
                        (pointerup)="endDrag(r.p)"
                        (pointercancel)="cancelDrag()"
                        (keydown)="onKey($event, r.p)"
                      >
                        <span class="absolute inset-y-0 left-0" [class]="r.p.kind === 'RUN' ? 'bg-ink/20' : 'bg-orchid/25'" [style.width.%]="r.p.progress" aria-hidden="true"></span>
                        <span class="relative truncate">{{ r.p.progress }} %@if (r.conflict) { · ⚠ }</span>
                        <span
                          class="absolute inset-y-0 right-0 w-2.5 cursor-ew-resize bg-transparent group-hover:bg-black/10 print:hidden"
                          aria-hidden="true"
                          (pointerdown)="$event.stopPropagation(); startDrag($event, r.p, 'resize')"
                        ></span>
                      </button>
                    }
                    @for (j of r.milestones; track j.id) {
                      <span class="absolute top-3.5 z-20 h-3 w-3 -translate-x-1/2 rotate-45 border-2 border-white" [class]="j.done ? 'bg-emerald-600' : 'bg-amber'" [style.left.%]="j.left" [title]="j.title" aria-hidden="true"></span>
                    }
                  </div>
                </div>
              }
            </div>
          } @empty {
            <p class="py-10 text-center text-sm text-ink-soft">Aucun projet sur cette période.</p>
          }

          <div class="mt-4 flex flex-wrap gap-x-5 gap-y-1 border-t border-slate-100 pt-3 text-xs text-ink-soft">
            <span class="flex items-center gap-1.5"><span class="h-2 w-4 rounded-sm bg-orchid-100 ring-2 ring-orchid"></span>Build</span>
            <span class="flex items-center gap-1.5"><span class="h-2 w-4 rounded-sm bg-slate-200 ring-2 ring-ink"></span>Run</span>
            <span class="flex items-center gap-1.5"><span class="h-2.5 w-2.5 rotate-45 bg-amber"></span>Jalon</span>
            <span class="flex items-center gap-1.5"><span class="h-2.5 w-2.5 rotate-45 bg-emerald-600"></span>Jalon atteint</span>
            <span class="flex items-center gap-1.5"><span class="h-3 w-0.5 bg-red-700"></span>Aujourd’hui</span>
            <span class="flex items-center gap-1.5"><span class="h-2 w-4 rounded-sm ring-2 ring-red-600"></span>Démarre avant la fin d’un prédécesseur</span>
            <span class="print:hidden">Glisser une barre la décale, tirer son bord droit change la fin. Au clavier : ← → d’une semaine, Maj + ← → pour la fin.</span>
          </div>
        </div>
      </div>

      @if (detail(); as d) {
        <section class="card mt-4 flex flex-wrap items-center gap-x-8 gap-y-3 p-4 print:hidden" aria-label="Projet sélectionné" aria-live="polite">
          <div class="min-w-56 flex-1">
            <p class="font-display text-lg font-semibold">{{ d.p.name }}</p>
            <p class="text-sm text-ink-soft">{{ d.sub }} · {{ date(d.p.startDate) }} → {{ date(d.p.endDate) }}</p>
          </div>
          <div><p class="text-xs text-ink-soft">Avancement</p><p class="text-lg font-bold">{{ d.p.progress }} %</p></div>
          <div><p class="text-xs text-ink-soft">Prochain jalon</p><p class="font-semibold">{{ d.next }}</p></div>
          <div><p class="text-xs text-ink-soft">Dépend de</p><p class="font-semibold" [class.text-red-800]="d.conflict">{{ d.deps }}</p></div>
          <a [routerLink]="['/admin/projets', d.p.id]" class="btn-primary">Ouvrir le projet</a>
        </section>
      }
    }
  `,
})
export class ProjectRoadmap implements OnInit {
  private readonly api = inject(Api);
  protected readonly today = todayInParis();
  protected readonly thisMonth = monthOf(this.today);
  protected readonly defaultFrom = addMonths(this.thisMonth, -2);
  protected readonly spans = [6, 12, 24];
  protected readonly date = frDate;

  protected readonly projects = signal<RoadmapProject[] | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly from = signal(this.defaultFrom);
  protected readonly months = signal(12);
  protected readonly group = signal<GroupBy>('client');
  protected readonly hideClosed = signal(false);
  protected readonly selected = signal<string | null>(null);
  /** Glisser en cours : décalage en jours affiché en direct, enregistré au relâchement. */
  private readonly drag = signal<Drag | null>(null);
  private readonly firstTrack = viewChild<ElementRef<HTMLElement>>('track');

  protected readonly win = computed(() => timelineWindow(this.from(), this.months()));
  protected readonly todayPos = computed(() => {
    const p = datePos(this.win(), this.today);
    return p >= 0 && p <= 100 ? p : null;
  });
  protected readonly periodLabel = computed(() => {
    const w = this.win();
    return `${this.monthLabel(w.start.slice(0, 7), true)} → ${this.monthLabel(w.end.slice(0, 7), true)}`;
  });

  /** Dates affichées : celles du projet, ou l'aperçu du glisser en cours. */
  private dates(p: RoadmapProject): { startDate: string; endDate: string } {
    const d = this.drag();
    return d && d.id === p.id && d.days ? shiftDates(p.startDate, p.endDate, d.days, d.mode) : p;
  }

  private readonly conflicts = computed(() => dependencyConflicts((this.projects() ?? []).map((p) => ({ ...p, ...this.dates(p) }))));

  protected readonly groups = computed(() => {
    const w = this.win();
    const all = (this.projects() ?? []).filter((p) => !this.hideClosed() || p.status !== 'CLOS');
    const key = (p: RoadmapProject) =>
      this.group() === 'client' ? (p.client ?? 'Sans client') : this.group() === 'lead' ? (p.lead ?? 'Sans chef de projet') : PROJECT_STATUS_LABELS[p.status];
    const rows = all
      .map((p) => {
        const d = this.dates(p);
        const conflict = this.conflicts().get(p.id);
        return {
          p,
          key: key(p),
          bar: barGeometry(w, d.startDate, d.endDate),
          conflict,
          sub: [this.group() === 'client' ? p.lead : p.client, PROJECT_KIND_LABELS[p.kind]].filter(Boolean).join(' · '),
          title: `${p.name} : ${frDate(d.startDate)} → ${frDate(d.endDate)}${conflict ? ` · démarre avant la fin de ${conflict.join(', ')}` : ''}`,
          aria: `${p.name}, du ${frDate(d.startDate)} au ${frDate(d.endDate)}, ${p.progress} %${conflict ? `, démarre avant la fin de ${conflict.join(', ')}` : ''}`,
          milestones: p.milestones
            .filter((m) => m.date >= w.start && m.date <= w.end)
            .map((m) => ({ id: m.id, done: m.done, left: datePos(w, m.date) + 50 / w.days, title: `${m.label} · ${frDate(m.date)}${m.done ? ' (atteint)' : ''}` })),
        };
      })
      .filter((r) => r.bar || r.milestones.length);
    const names = [...new Set(rows.map((r) => r.key))].sort((a, b) => a.localeCompare(b));
    return names.map((name) => ({ name, rows: rows.filter((r) => r.key === name) }));
  });
  protected readonly visibleCount = computed(() => this.groups().reduce((n, g) => n + g.rows.length, 0));

  protected readonly detail = computed(() => {
    const p = this.projects()?.find((x) => x.id === this.selected());
    if (!p) return null;
    const byId = new Map((this.projects() ?? []).map((x) => [x.id, x]));
    const next = p.milestones.find((m) => !m.done && m.date >= this.today);
    return {
      p,
      sub: [p.client, p.lead].filter(Boolean).join(' · ') || PROJECT_KIND_LABELS[p.kind],
      next: next ? `${next.label} · ${frDate(next.date)}` : 'Aucun',
      deps: p.dependsOn.map((id) => byId.get(id)?.name).filter(Boolean).join(', ') || 'Aucune',
      conflict: this.conflicts().has(p.id),
    };
  });

  async ngOnInit(): Promise<void> {
    try {
      this.projects.set(await this.api.roadmap());
    } catch (err) {
      this.error.set(apiError(err).error);
      this.projects.set([]);
    }
  }

  protected monthLabel(month: string, withYear = false): string {
    const m = MONTH_SHORT[Number(month.slice(5)) - 1];
    if (withYear) return `${m} ${month.slice(0, 4)}`;
    return month.endsWith('-01') ? `${m} ${month.slice(2, 4)}` : m;
  }

  protected seg(on: boolean): string {
    const base = 'rounded-md px-2.5 py-1 text-sm font-medium transition-colors';
    return on ? `${base} bg-white text-orchid-700 shadow-sm` : `${base} text-ink-soft hover:text-ink`;
  }

  protected shift(n: number): void {
    this.from.set(addMonths(this.from(), n * Math.max(1, Math.floor(this.months() / 2))));
  }

  protected barClass(r: { p: RoadmapProject; conflict?: string[] }): string {
    const kind = r.p.kind === 'RUN' ? 'border-ink bg-slate-100' : 'border-orchid bg-orchid-50';
    const state = r.conflict ? ' !border-red-600' : '';
    const sel = this.selected() === r.p.id ? ' ring-2 ring-amber ring-offset-1' : '';
    const dragging = this.drag()?.id === r.p.id ? ' cursor-grabbing shadow-lg' : ' cursor-grab';
    return kind + state + sel + dragging;
  }

  protected startDrag(e: PointerEvent, p: RoadmapProject, mode: 'move' | 'resize'): void {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).closest('button')?.setPointerCapture(e.pointerId);
    this.drag.set({ id: p.id, mode, x: e.clientX, days: 0, moved: false });
  }

  protected moveDrag(e: PointerEvent, track: HTMLElement): void {
    const d = this.drag();
    if (!d) return;
    const width = track.getBoundingClientRect().width || this.firstTrack()?.nativeElement.getBoundingClientRect().width || 1;
    const days = Math.round(((e.clientX - d.x) / width) * this.win().days);
    if (days !== d.days || Math.abs(e.clientX - d.x) > 3) this.drag.set({ ...d, days, moved: d.moved || Math.abs(e.clientX - d.x) > 3 });
  }

  protected async endDrag(p: RoadmapProject): Promise<void> {
    const d = this.drag();
    if (!d || d.id !== p.id) return;
    if (!d.moved || !d.days) {
      this.drag.set(null);
      this.selected.set(this.selected() === p.id ? null : p.id);
      return;
    }
    // Fin du glisser avant l'enregistrement : un nouveau glisser peut commencer pendant l'appel.
    this.drag.set(null);
    await this.save(p, shiftDates(p.startDate, p.endDate, d.days, d.mode));
  }

  protected cancelDrag(): void {
    this.drag.set(null);
  }

  protected onKey(e: KeyboardEvent, p: RoadmapProject): void {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      this.selected.set(this.selected() === p.id ? null : p.id);
      return;
    }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    void this.save(p, shiftDates(p.startDate, p.endDate, e.key === 'ArrowLeft' ? -7 : 7, e.shiftKey ? 'resize' : 'move'));
  }

  /** Enregistre les nouvelles dates (optimiste), restaure en cas d'erreur. */
  private async save(p: RoadmapProject, next: { startDate: string; endDate: string }): Promise<void> {
    if (next.startDate === p.startDate && next.endDate === p.endDate) return;
    const before = this.projects();
    this.projects.update((list) => list?.map((x) => (x.id === p.id ? { ...x, ...next } : x)) ?? null);
    this.error.set(null);
    try {
      await this.api.updateProject(p.id, next);
    } catch (err) {
      this.projects.set(before);
      this.error.set(apiError(err).error);
    }
  }

  protected print(): void {
    window.print();
  }
}
