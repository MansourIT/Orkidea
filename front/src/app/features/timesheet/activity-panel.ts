import { CdkDrag, CdkDragHandle, type CdkDragDrop, CdkDropList, moveItemInArray } from '@angular/cdk/drag-drop';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NgIcon } from '@ng-icons/core';
import type { Activity } from '@shared/types';
import { formatMinutes } from '@shared/astreintes';
import { TimesheetStore, type ActivityGroup } from './timesheet.store';

/**
 * Palette des activités : puces compactes groupées par mission, puis les absences.
 * Un réglage unique Journée / ½ journée, un filtre (un code + Entrée sélectionne), les activités récentes,
 * l'ordre par glisser-déposer à l'intérieur d'un groupe.
 */
@Component({
  selector: 'app-activity-panel',
  imports: [NgIcon, CdkDropList, CdkDrag, CdkDragHandle],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block min-w-0' },
  template: `
    <section class="card flex flex-col gap-3 p-4 lg:gap-4" aria-labelledby="activites-titre">
      <div class="flex items-baseline justify-between gap-2">
        <h2 id="activites-titre" class="text-base font-semibold">Activités</h2>
        @if (!store.editable()) { <span class="text-xs text-ink-soft">Légende</span> }
      </div>

      @if (store.editable()) {
        <div class="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1" role="group" aria-label="Quantité posée par clic">
          <button type="button" [class]="segClass(!store.half())" [attr.aria-pressed]="!store.half()" (click)="store.half.set(false)">Journée</button>
          <button type="button" [class]="segClass(store.half())" [attr.aria-pressed]="store.half()" (click)="store.half.set(true)">½ journée</button>
        </div>

        @if (total() > 5) {
          <div class="hidden lg:block">
            <label for="filtre-activites" class="sr-only">Filtrer les activités</label>
            <div class="relative">
              <ng-icon name="lucideSearch" size="14" class="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-soft" aria-hidden="true" />
              <input
                id="filtre-activites"
                type="search"
                class="input py-1.5 pl-8 text-sm"
                placeholder="Filtrer ou taper un code"
                autocomplete="off"
                [value]="filter()"
                (input)="filter.set($any($event.target).value)"
                (keydown.enter)="pickFirst($event)"
                (keydown.escape)="reset()"
                aria-describedby="filtre-aide"
              />
            </div>
            <p id="filtre-aide" class="mt-1 text-[11px] text-ink-soft">Entrée sélectionne, Échap désélectionne.</p>
          </div>
        }

        @if (!query() && store.recentActivities().length) {
          <div class="hidden lg:block">
            <h3 class="mb-1.5 text-[11px] font-semibold tracking-wide text-ink-soft uppercase">Récentes</h3>
            <div class="flex flex-wrap gap-1.5">
              @for (a of store.recentActivities(); track a.id) {
                <button
                  type="button"
                  class="inline-flex h-7 items-center gap-1.5 rounded-full border-2 px-2.5 font-mono text-xs font-semibold text-ink transition-colors"
                  [class]="store.selectedId() === a.id ? 'border-orchid bg-orchid-50' : 'border-transparent bg-slate-100 hover:bg-slate-200'"
                  [attr.aria-pressed]="store.selectedId() === a.id"
                  [attr.aria-label]="'Récente : ' + name(a)"
                  [title]="name(a)"
                  (click)="store.select(a.id)"
                >
                  <span class="h-2 w-2 rounded-full" [style.background]="a.color" aria-hidden="true"></span>{{ a.code }}
                </button>
              }
            </div>
          </div>
        }
      }

      @for (g of groups(); track g.name) {
        <div>
          <h3 class="mb-1 text-[11px] font-semibold tracking-wide text-ink-soft uppercase">{{ g.name }}</h3>
          <div
            cdkDropList
            [cdkDropListData]="g"
            [cdkDropListDisabled]="!store.editable() || !!query()"
            (cdkDropListDropped)="drop($event)"
            class="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0 lg:pb-0"
            [attr.aria-label]="g.name"
          >
            @for (a of g.activities; track a.id) {
              <div cdkDrag [cdkDragData]="a" class="group relative flex shrink-0 items-center lg:w-full">
                <button
                  type="button"
                  class="flex min-h-10 min-w-0 items-center gap-2 rounded-lg border-2 px-2 py-1.5 text-left text-sm whitespace-nowrap text-ink transition-colors disabled:cursor-default lg:w-full"
                  [class]="store.selectedId() === a.id ? 'border-orchid bg-orchid-50 font-semibold' : 'border-transparent hover:bg-slate-50'"
                  [disabled]="!store.editable()"
                  [attr.aria-pressed]="store.selectedId() === a.id"
                  [attr.aria-label]="'Pinceau : ' + name(a)"
                  [title]="name(a)"
                  (click)="store.select(a.id)"
                >
                  <span class="h-2.5 w-2.5 shrink-0 rounded-full" [style.background]="a.color" aria-hidden="true"></span>
                  <span class="w-9 shrink-0 rounded bg-slate-100 px-1 text-center font-mono text-[10px] font-semibold leading-5 text-ink">{{ a.code }}</span>
                  <span class="min-w-0 lg:flex-1 lg:truncate">{{ a.label }}</span>
                  @if (store.selectedId() === a.id) {
                    <ng-icon name="lucideCircleCheck" size="16" class="shrink-0 text-orchid" aria-hidden="true" />
                  }
                </button>
                @if (store.editable() && !query()) {
                  <span
                    cdkDragHandle
                    class="absolute top-1/2 -left-3 hidden -translate-y-1/2 cursor-grab text-slate-400 group-hover:block hover:text-ink-soft"
                    title="Glisser pour réordonner"
                    aria-hidden="true"
                  ><ng-icon name="lucideGripVertical" size="14" /></span>
                }
              </div>
            }
          </div>
        </div>
      } @empty {
        <p class="text-sm text-ink-soft">{{ query() ? 'Aucune activité ne correspond.' : 'Aucune mission active.' }}</p>
      }

      @if (store.onCallMissions().length) {
        @let t = store.onCallSummary();
        <div>
          <h3 class="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-ink-soft uppercase">
            <ng-icon name="lucideSiren" size="14" class="text-red-600" aria-hidden="true" /> Astreintes
          </h3>
          <div class="rounded-xl border border-red-100 bg-red-50/40 p-3 text-xs">
            <p class="text-ink">
              <span class="font-semibold">{{ t.days }}</span> jour{{ t.days > 1 ? 's' : '' }} d’astreinte ·
              <span class="font-semibold">{{ format(t.minutes) }}</span> d’intervention
            </p>
            @if (t.minutes) { <p class="mt-0.5 text-ink-soft">dont nuit {{ format(t.night) }} · week-end {{ format(t.weekend) }} · férié {{ format(t.holiday) }}</p> }
            @if (store.editable()) {
              <p class="mt-1.5 text-ink-soft">Cliquez sur un jour pour ajouter une astreinte et ses interventions (avec une activité sélectionnée : bouton « + » de la case). Les jours d’astreinte portent l’indicateur AST.</p>
            }
          </div>
        </div>
      }
    </section>
  `,
})
export class ActivityPanel {
  protected readonly store = inject(TimesheetStore);
  protected readonly format = formatMinutes;
  protected readonly filter = signal('');
  protected readonly query = computed(() => this.filter().trim().toLowerCase());
  protected readonly total = computed(() => this.store.workActivities().length + this.store.absenceActivities().length);

  /** Groupes filtrés : code, libellé ou mission contenant le texte saisi. */
  protected readonly groups = computed<ActivityGroup[]>(() => {
    const q = this.query();
    const groups = this.store.activityGroups();
    if (!q) return groups;
    return groups
      .map((g) => ({ ...g, activities: g.activities.filter((a) => `${a.code} ${a.label} ${g.name}`.toLowerCase().includes(q)) }))
      .filter((g) => g.activities.length);
  });

  protected name(a: Activity): string {
    return a.missionLabel ? `${a.missionLabel} – ${a.label}` : a.label;
  }

  protected segClass(on: boolean): string {
    const base = 'rounded-md px-3 py-1.5 text-sm font-medium transition-colors';
    return on ? `${base} bg-white text-orchid-700 shadow-sm` : `${base} text-ink-soft hover:text-ink`;
  }

  /** Entrée : le code exact s'il existe, sinon la première activité filtrée. */
  protected pickFirst(event: Event): void {
    event.preventDefault();
    const q = this.query();
    if (!q) return;
    const all = this.groups().flatMap((g) => g.activities);
    const hit = all.find((a) => a.code.toLowerCase() === q) ?? all[0];
    if (!hit) return;
    if (this.store.selectedId() !== hit.id) this.store.select(hit.id);
    this.filter.set('');
  }

  protected reset(): void {
    this.filter.set('');
    this.store.clearBrush();
  }

  /** Réordonne à l'intérieur d'un groupe ; les autres activités gardent leur place. */
  drop(event: CdkDragDrop<ActivityGroup>): void {
    if (event.previousIndex === event.currentIndex) return;
    const group = [...event.container.data.activities];
    moveItemInArray(group, event.previousIndex, event.currentIndex);
    const ids = new Set(group.map((a) => a.id));
    const all = [...this.store.workActivities(), ...this.store.absenceActivities()];
    let i = 0;
    const ordered = all.map((a) => (ids.has(a.id) ? group[i++] : a));
    void this.store.reorder(ordered.map((a) => a.id));
  }
}
