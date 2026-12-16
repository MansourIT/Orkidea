import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon } from '@ng-icons/core';
import type { TodoItem, TodoSeverity } from '@shared/suivi';
import { Api, apiError } from '../../core/api';

const BAR: Record<TodoSeverity, string> = { haute: 'bg-red-500', moyenne: 'bg-amber', info: 'bg-orchid-300' };
const SEVERITY_LABEL: Record<TodoSeverity, string> = { haute: 'Urgent', moyenne: 'À faire', info: 'À surveiller' };

/** Onglet « À faire » : prochaines actions de toutes les missions (contrats, accès, factures), urgentes d'abord. */
@Component({
  selector: 'app-admin-todo',
  imports: [NgIcon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="mb-4 flex flex-wrap items-end justify-between gap-3">
      <p class="max-w-prose text-sm text-ink-soft">Ce qui attend une action de votre part, calculé à partir des missions, contrats, CRA et factures.</p>
      <a class="btn-primary" routerLink="/admin/nouvelle-mission"><ng-icon name="lucidePlus" size="16" aria-hidden="true" /> Nouvelle mission</a>
    </div>

    @if (error()) { <div class="alert-error mb-4" role="alert">{{ error() }}</div> }

    @if (loading()) {
      <div class="card flex items-center gap-2 p-8 text-sm text-ink-soft"><ng-icon name="lucideLoaderCircle" size="16" class="animate-spin" aria-hidden="true" /> Chargement…</div>
    } @else if (!items().length) {
      <div class="card flex flex-col items-center gap-2 p-10 text-center">
        <span class="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-50 text-emerald-700"><ng-icon name="lucideCircleCheck" size="22" aria-hidden="true" /></span>
        <p class="font-semibold text-ink">Rien à faire pour le moment</p>
        <p class="text-sm text-ink-soft">Contrats signés, consultants connectés, factures à jour.</p>
      </div>
    } @else {
      @if (counts().haute) {
        <p class="mb-3 text-sm font-medium text-red-800">{{ counts().haute }} action{{ counts().haute > 1 ? 's' : '' }} urgente{{ counts().haute > 1 ? 's' : '' }}</p>
      }
      <ul class="space-y-2" aria-label="Actions à faire">
        @for (t of items(); track $index) {
          <li class="card grid grid-cols-[4px_minmax(0,1fr)_auto] items-center gap-4 overflow-hidden py-3 pr-4">
            <span class="self-stretch" [class]="bar[t.severity]" aria-hidden="true"></span>
            <div class="min-w-0">
              <p class="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
                {{ t.title }}
                <span class="sr-only">({{ severityLabel[t.severity] }})</span>
              </p>
              <p class="truncate text-xs text-ink-soft">{{ t.detail }}</p>
            </div>
            <div class="flex shrink-0 items-center gap-1">
              @if (t.missionId) {
                <a class="btn-ghost px-2 py-1.5 text-xs" [routerLink]="['/admin/missions', t.missionId]" [attr.aria-label]="'Dossier de la mission : ' + t.detail">Dossier</a>
              }
              <a class="btn-secondary py-1.5 text-xs" [routerLink]="t.link.path" [queryParams]="t.link.query ?? null">{{ t.actionLabel }}</a>
            </div>
          </li>
        }
      </ul>
    }
  `,
})
export class AdminTodo implements OnInit {
  private readonly api = inject(Api);
  protected readonly bar = BAR;
  protected readonly severityLabel = SEVERITY_LABEL;
  protected readonly items = signal<TodoItem[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly counts = computed(() => ({ haute: this.items().filter((t) => t.severity === 'haute').length }));

  async ngOnInit(): Promise<void> {
    try {
      this.items.set(await this.api.todo());
    } catch (err) {
      this.error.set(apiError(err).error);
    } finally {
      this.loading.set(false);
    }
  }
}
