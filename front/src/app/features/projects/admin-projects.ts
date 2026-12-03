import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { NgIcon } from '@ng-icons/core';
import { frDate, todayInParis } from '@shared/dates';
import { PROJECT_KIND_LABELS, PROJECT_STATUS_LABELS, WEATHER_LABELS, type ProjectStatus, type ProjectSummary } from '@shared/projets';
import type { AdminUser, Client } from '@shared/types';
import { Api, apiError } from '../../core/api';
import { STATUS_CLASSES, WEATHER, euros } from './project-ui';

type Filter = 'TOUS' | ProjectStatus;

/** Portefeuille : indicateurs, filtres, tableau ou cartes, création d'un projet. */
@Component({
  selector: 'app-admin-projects',
  imports: [NgIcon, RouterLink, ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
      <p class="text-sm text-ink-soft">Budget, réel et météo de chaque projet. Le réel interne vient des CRA validés des missions rattachées.</p>
      <button type="button" class="btn-primary" (click)="creating.set(!creating())" [attr.aria-expanded]="creating()">
        <ng-icon name="lucidePlus" size="16" aria-hidden="true" /> Nouveau projet
      </button>
    </div>

    @if (error()) { <div class="alert-error mb-4" role="alert">{{ error() }}</div> }

    @if (creating()) {
      <form [formGroup]="form" (ngSubmit)="create()" class="card mb-5 grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-4" aria-label="Nouveau projet" novalidate>
        <div class="sm:col-span-2"><label for="pj-name" class="label">Nom du projet</label><input id="pj-name" class="input" formControlName="name" autocomplete="off" /></div>
        <div>
          <label for="pj-client" class="label">Client</label>
          <select id="pj-client" class="input" formControlName="clientId"><option value="">—</option>@for (c of clients(); track c.id) { <option [value]="c.id">{{ c.name }}</option> }</select>
        </div>
        <div>
          <label for="pj-lead" class="label">Chef de projet</label>
          <select id="pj-lead" class="input" formControlName="leadId"><option value="">—</option>@for (u of users(); track u.id) { <option [value]="u.id">{{ u.name }}</option> }</select>
        </div>
        <div>
          <label for="pj-kind" class="label">Nature</label>
          <select id="pj-kind" class="input" formControlName="kind"><option value="BUILD">Build (projet)</option><option value="RUN">Run (maintien)</option></select>
        </div>
        <div><label for="pj-start" class="label">Début</label><input id="pj-start" type="date" class="input" formControlName="startDate" /></div>
        <div><label for="pj-end" class="label">Fin prévue</label><input id="pj-end" type="date" class="input" formControlName="endDate" /></div>
        <div class="flex items-end justify-end gap-2">
          <button type="button" class="btn-secondary" (click)="creating.set(false)">Annuler</button>
          <button type="submit" class="btn-primary" [disabled]="busy()">Créer</button>
        </div>
      </form>
    }

    <div class="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <div class="card p-4"><p class="text-xs font-medium text-ink-soft">Budget des projets actifs</p><p class="mt-1 font-display text-2xl font-semibold">{{ euro(kpi().budget) }}</p><p class="text-xs text-ink-soft">{{ kpi().active }} projet{{ kpi().active > 1 ? 's' : '' }}</p></div>
      <div class="card p-4">
        <p class="text-xs font-medium text-ink-soft">Consommé (CRA validés + dépenses)</p><p class="mt-1 font-display text-2xl font-semibold">{{ euro(kpi().real) }}</p>
        <div class="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100"><div class="h-full bg-orchid" [style.width.%]="kpi().pct"></div></div>
      </div>
      <div class="card p-4"><p class="text-xs font-medium text-ink-soft">Atterrissage prévu</p><p class="mt-1 font-display text-2xl font-semibold">{{ euro(kpi().landing) }}</p>
        @if (kpi().landing > kpi().budget) { <p class="text-xs font-semibold text-red-800">+{{ euro(kpi().landing - kpi().budget) }} au-dessus du budget</p> } @else { <p class="text-xs text-ink-soft">dans le budget</p> }
      </div>
      <div class="card p-4" [class.!bg-red-50]="kpi().watch.length > 0">
        <p class="text-xs font-medium text-ink-soft">À surveiller</p>
        <p class="mt-1 font-display text-2xl font-semibold" [class.text-red-800]="kpi().watch.length > 0">{{ kpi().watch.length }} projet{{ kpi().watch.length > 1 ? 's' : '' }}</p>
        <p class="truncate text-xs text-ink-soft">{{ kpi().watch.join(', ') || 'Aucune dérive' }}</p>
      </div>
    </div>

    <div class="mb-3 flex flex-wrap items-center gap-2">
      <div role="group" aria-label="Filtrer par statut" class="flex flex-wrap gap-1.5">
        @for (f of filters(); track f.id) {
          <button type="button" class="rounded-full border px-3 py-1 text-sm font-medium transition-colors" [class]="filter() === f.id ? 'border-orchid bg-orchid text-white' : 'border-slate-200 bg-white text-ink hover:bg-slate-50'" [attr.aria-pressed]="filter() === f.id" (click)="filter.set(f.id)">
            {{ f.label }} <span class="opacity-75">{{ f.count }}</span>
          </button>
        }
      </div>
      <div role="group" aria-label="Affichage" class="ml-auto grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
        <button type="button" [class]="seg(view() === 'tableau')" [attr.aria-pressed]="view() === 'tableau'" (click)="view.set('tableau')">Tableau</button>
        <button type="button" [class]="seg(view() === 'cartes')" [attr.aria-pressed]="view() === 'cartes'" (click)="view.set('cartes')">Cartes</button>
      </div>
    </div>

    @if (!projects()) {
      <p class="card flex items-center gap-2 p-8 text-sm text-ink-soft" role="status"><ng-icon name="lucideLoaderCircle" size="16" class="animate-spin" aria-hidden="true" /> Chargement…</p>
    } @else if (view() === 'tableau') {
      <div class="card overflow-x-auto">
        <table class="w-full min-w-[56rem] text-sm">
          <thead class="bg-slate-50 text-left text-xs text-ink-soft">
            <tr>
              <th scope="col" class="px-4 py-3 font-medium">Projet</th>
              <th scope="col" class="px-4 py-3 font-medium">Météo</th>
              <th scope="col" class="px-4 py-3 font-medium">Avancement</th>
              <th scope="col" class="px-4 py-3 font-medium">Budget consommé</th>
              <th scope="col" class="px-4 py-3 font-medium">Fin prévue</th>
              <th scope="col" class="px-4 py-3 font-medium">Statut</th>
            </tr>
          </thead>
          <tbody>
            @for (p of filtered(); track p.id) {
              <tr class="border-t border-slate-100 hover:bg-slate-50">
                <td class="px-4 py-3"><a [routerLink]="['/admin/projets', p.id]" class="font-semibold text-ink hover:text-orchid hover:underline">{{ p.name }}</a><span class="block text-xs text-ink-soft">{{ sub(p) }}</span></td>
                <td class="px-4 py-3"><span class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold" [class]="weather[p.weather].classes"><ng-icon [name]="weather[p.weather].icon" size="14" aria-hidden="true" />{{ weatherLabels[p.weather] }}</span></td>
                <td class="px-4 py-3"><div class="h-1.5 w-32 overflow-hidden rounded-full bg-slate-100"><div class="h-full bg-ink" [style.width.%]="p.progress"></div></div><span class="text-xs text-ink-soft">{{ p.progress }} %</span></td>
                <td class="px-4 py-3">
                  <div class="h-1.5 w-40 overflow-hidden rounded-full bg-slate-100"><div class="h-full" [class]="drift(p) ? 'bg-red-600' : 'bg-orchid'" [style.width.%]="min(p.consumedPct)"></div></div>
                  <span class="text-xs" [class]="drift(p) ? 'font-semibold text-red-800' : 'text-ink-soft'">{{ euro(p.totals.real) }} / {{ euro(p.totals.budget) }}</span>
                </td>
                <td class="px-4 py-3 text-ink-soft">{{ date(p.endDate) }}</td>
                <td class="px-4 py-3"><span class="rounded-full px-2.5 py-0.5 text-xs font-semibold" [class]="statusClasses[p.status]">{{ statusLabels[p.status] }}</span></td>
              </tr>
            } @empty {
              <tr><td colspan="6" class="px-4 py-10 text-center text-ink-soft">{{ projects()!.length ? 'Aucun projet avec ce statut.' : 'Aucun projet. Créez le premier avec « Nouveau projet ».' }}</td></tr>
            }
          </tbody>
        </table>
      </div>
    } @else {
      <ul class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        @for (p of filtered(); track p.id) {
          <li>
            <a [routerLink]="['/admin/projets', p.id]" class="card flex h-full flex-col gap-2.5 p-4 transition-shadow hover:shadow-md">
              <span class="flex justify-between gap-2">
                <span class="rounded-full px-2.5 py-0.5 text-xs font-semibold" [class]="statusClasses[p.status]">{{ statusLabels[p.status] }}</span>
                <span class="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold" [class]="weather[p.weather].classes"><ng-icon [name]="weather[p.weather].icon" size="14" aria-hidden="true" />{{ weatherLabels[p.weather] }}</span>
              </span>
              <span><span class="block font-display text-base font-semibold text-ink">{{ p.name }}</span><span class="block text-xs text-ink-soft">{{ sub(p) }}</span></span>
              <span class="text-xs text-ink-soft">Avancement {{ p.progress }} %</span>
              <span class="block h-1.5 overflow-hidden rounded-full bg-slate-100"><span class="block h-full bg-ink" [style.width.%]="p.progress"></span></span>
              <span class="text-xs" [class]="drift(p) ? 'font-semibold text-red-800' : 'text-ink-soft'">Budget : {{ euro(p.totals.real) }} / {{ euro(p.totals.budget) }}</span>
              <span class="block h-1.5 overflow-hidden rounded-full bg-slate-100"><span class="block h-full" [class]="drift(p) ? 'bg-red-600' : 'bg-orchid'" [style.width.%]="min(p.consumedPct)"></span></span>
            </a>
          </li>
        } @empty {
          <li class="card p-8 text-center text-sm text-ink-soft sm:col-span-2 xl:col-span-3">Aucun projet.</li>
        }
      </ul>
    }
  `,
})
export class AdminProjects implements OnInit {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  protected readonly projects = signal<ProjectSummary[] | null>(null);
  protected readonly clients = signal<Client[]>([]);
  protected readonly users = signal<AdminUser[]>([]);
  protected readonly filter = signal<Filter>('TOUS');
  protected readonly view = signal<'tableau' | 'cartes'>('tableau');
  protected readonly creating = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly statusLabels = PROJECT_STATUS_LABELS;
  protected readonly statusClasses = STATUS_CLASSES;
  protected readonly weather = WEATHER;
  protected readonly weatherLabels = WEATHER_LABELS;
  protected readonly euro = euros;
  protected readonly date = frDate;
  protected readonly min = (n: number) => Math.min(100, n);

  protected readonly form = inject(NonNullableFormBuilder).group({
    name: ['', [Validators.required, Validators.maxLength(120)]],
    clientId: [''],
    leadId: [''],
    kind: ['BUILD' as 'BUILD' | 'RUN'],
    startDate: [todayInParis(), Validators.required],
    endDate: ['', Validators.required],
  });

  protected readonly filtered = computed(() => (this.projects() ?? []).filter((p) => this.filter() === 'TOUS' || p.status === this.filter()));
  protected readonly filters = computed(() => {
    const all = this.projects() ?? [];
    const ids: Filter[] = ['TOUS', 'EN_COURS', 'CADRAGE', 'SUSPENDU', 'CLOS'];
    return ids.map((id) => ({ id, label: id === 'TOUS' ? 'Tous' : PROJECT_STATUS_LABELS[id], count: all.filter((p) => id === 'TOUS' || p.status === id).length }));
  });
  /** Indicateurs du portefeuille : projets non clos. */
  protected readonly kpi = computed(() => {
    const active = (this.projects() ?? []).filter((p) => p.status !== 'CLOS');
    const sum = (f: (p: ProjectSummary) => number) => active.reduce((n, p) => n + f(p), 0);
    const budget = sum((p) => p.totals.budget);
    const real = sum((p) => p.totals.real);
    return {
      active: active.length, budget, real, landing: sum((p) => p.totals.landing),
      pct: budget ? Math.min(100, Math.round((real / budget) * 100)) : 0,
      watch: active.filter((p) => p.alerts.some((a) => a.kind === 'DERIVE' || a.kind === 'DEPASSEMENT')).map((p) => p.name),
    };
  });

  async ngOnInit(): Promise<void> {
    try {
      const [projects, clients, users] = await Promise.all([this.api.projects(), this.api.clients(), this.api.users()]);
      this.projects.set(projects);
      this.clients.set(clients);
      this.users.set(users.filter((u) => u.active));
    } catch (err) {
      this.error.set(apiError(err).error);
      this.projects.set([]);
    }
  }

  protected sub(p: ProjectSummary): string {
    return [p.client, p.lead, PROJECT_KIND_LABELS[p.kind]].filter(Boolean).join(' · ');
  }

  protected drift(p: ProjectSummary): boolean {
    return p.alerts.some((a) => a.kind === 'DERIVE');
  }

  protected seg(on: boolean): string {
    const base = 'rounded-md px-3 py-1 text-sm font-medium transition-colors';
    return on ? `${base} bg-white text-orchid-700 shadow-sm` : `${base} text-ink-soft hover:text-ink`;
  }

  async create(): Promise<void> {
    const v = this.form.getRawValue();
    if (this.form.invalid) {
      this.error.set('Nom, début et fin prévue sont obligatoires.');
      return;
    }
    if (v.endDate < v.startDate) {
      this.error.set('La fin doit être postérieure au début.');
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const { id } = await this.api.createProject({ name: v.name.trim(), clientId: v.clientId || null, leadId: v.leadId || null, kind: v.kind, startDate: v.startDate, endDate: v.endDate });
      void this.router.navigate(['/admin/projets', id]);
    } catch (err) {
      const e = apiError(err);
      this.error.set(e.details?.length ? `${e.error} : ${e.details.join(' ; ')}` : e.error);
    } finally {
      this.busy.set(false);
    }
  }
}
