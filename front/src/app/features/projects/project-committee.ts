import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon } from '@ng-icons/core';
import { frDate, todayInParis } from '@shared/dates';
import { REQUEST_ACTION_LABELS } from '@shared/arbitrage';
import type { CommitteeReport } from '@shared/comite';
import { PROJECT_STATUS_LABELS, WEATHER_LABELS, type ProjectAlert } from '@shared/projets';
import { Api, apiError } from '../../core/api';
import { STATUS_CLASSES, WEATHER, euros } from './project-ui';

const ALERT_LABELS: Record<ProjectAlert['kind'], string> = { DERIVE: 'Dérive', DEPASSEMENT: 'Dépassement', TJM_MANQUANT: 'TJM manquant', HORS_BUDGET: 'Hors budget' };

/** Synthèse du portefeuille pour le comité : indicateurs, projets à risque, jalons, demandes, décisions, export PDF. */
@Component({
  selector: 'app-project-committee',
  imports: [NgIcon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="mb-4 flex flex-wrap items-center gap-2">
      <div role="group" aria-label="Période des jalons et décisions" class="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
        @for (n of periods; track n) {
          <button type="button" [class]="seg(days() === n)" [attr.aria-pressed]="days() === n" (click)="setDays(n)">{{ n }} jours</button>
        }
      </div>
      @if (report(); as r) { <span class="text-sm text-ink-soft">Situation au {{ date(r.date) }}</span> }
      <a class="btn-primary ml-auto" [href]="pdfUrl()" download><ng-icon name="lucideDownload" size="16" aria-hidden="true" /> Télécharger le PDF</a>
    </div>

    @if (error()) { <div class="alert-error mb-4" role="alert">{{ error() }}</div> }

    @if (!report()) {
      <p class="card flex items-center gap-2 p-8 text-sm text-ink-soft" role="status"><ng-icon name="lucideLoaderCircle" size="16" class="animate-spin" aria-hidden="true" /> Chargement…</p>
    } @else {
      @let r = report()!;
      <div class="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div class="card p-4"><p class="text-xs font-medium text-ink-soft">Projets en cours</p><p class="mt-1 font-display text-2xl font-semibold">{{ r.totals.projects }}</p></div>
        <div class="card p-4"><p class="text-xs font-medium text-ink-soft">Budget</p><p class="mt-1 font-display text-2xl font-semibold">{{ euro(r.totals.budget) }}</p></div>
        <div class="card p-4"><p class="text-xs font-medium text-ink-soft">Consommé</p><p class="mt-1 font-display text-2xl font-semibold text-orchid">{{ euro(r.totals.real) }}</p>@if (r.totals.budget) { <p class="text-xs text-ink-soft">{{ pct(r.totals.real, r.totals.budget) }} % du budget</p> }</div>
        <div class="card p-4"><p class="text-xs font-medium text-ink-soft">Atterrissage</p><p class="mt-1 font-display text-2xl font-semibold" [class.text-red-800]="over() > 0">{{ euro(r.totals.landing) }}</p><p class="text-xs" [class]="over() > 0 ? 'font-semibold text-red-800' : 'text-ink-soft'">{{ over() > 0 ? '+' + euro(over()) : 'dans le budget' }}</p></div>
        <div class="card col-span-2 p-4 lg:col-span-1">
          <p class="text-xs font-medium text-ink-soft">Météo</p>
          <ul class="mt-1.5 space-y-1 text-sm">
            @for (w of weathers; track w) {
              <li class="flex items-center gap-2"><span class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold" [class]="weather[w].classes"><ng-icon [name]="weather[w].icon" size="13" aria-hidden="true" />{{ weatherLabels[w] }}</span><span class="font-semibold">{{ r.weather[w] }}</span></li>
            }
          </ul>
        </div>
      </div>

      <section class="card mt-4 overflow-x-auto" aria-labelledby="comite-projets">
        <h2 id="comite-projets" class="px-4 pt-4 pb-2 text-base font-semibold">Projets en cours, les plus à risque d’abord</h2>
        <table class="w-full min-w-[52rem] text-sm">
          <thead class="bg-slate-50 text-left text-xs text-ink-soft">
            <tr>
              <th scope="col" class="px-4 py-2.5 font-medium">Projet</th>
              <th scope="col" class="px-3 py-2.5 font-medium">Météo</th>
              <th scope="col" class="px-3 py-2.5 font-medium">Avancement</th>
              <th scope="col" class="px-3 py-2.5 text-right font-medium">Consommé / budget</th>
              <th scope="col" class="px-3 py-2.5 text-right font-medium">Atterrissage</th>
              <th scope="col" class="px-3 py-2.5 font-medium">Fin</th>
              <th scope="col" class="px-4 py-2.5 font-medium">Alertes</th>
            </tr>
          </thead>
          <tbody>
            @for (p of r.projects; track p.id) {
              <tr class="border-t border-slate-100">
                <td class="px-4 py-2.5"><a [routerLink]="['/admin/projets', p.id]" class="font-semibold text-ink hover:text-orchid hover:underline">{{ p.name }}</a><span class="block text-xs text-ink-soft">{{ [p.client, p.lead].filter(truthy).join(' · ') || '—' }}</span></td>
                <td class="px-3 py-2.5"><span class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold" [class]="weather[p.weather].classes"><ng-icon [name]="weather[p.weather].icon" size="13" aria-hidden="true" />{{ weatherLabels[p.weather] }}</span></td>
                <td class="px-3 py-2.5">{{ p.progress }} % <span class="ml-1 rounded-full px-2 py-0.5 text-[11px] font-semibold" [class]="statusClasses[p.status]">{{ statusLabels[p.status] }}</span></td>
                <td class="px-3 py-2.5 text-right" [class.text-red-800]="p.consumedPct - p.progress >= 20">{{ euro(p.real) }} / {{ euro(p.budget) }}</td>
                <td class="px-3 py-2.5 text-right" [class]="p.budget && p.landing > p.budget ? 'font-semibold text-red-800' : ''">{{ euro(p.landing) }}</td>
                <td class="px-3 py-2.5 text-ink-soft">{{ date(p.endDate) }}</td>
                <td class="px-4 py-2.5">
                  @for (a of p.alerts; track a.kind) { <span class="mr-1 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-800" [title]="a.message">{{ alertLabels[a.kind] }}</span> } @empty { <span class="text-ink-soft">—</span> }
                </td>
              </tr>
            } @empty {
              <tr><td colspan="7" class="px-4 py-8 text-center text-ink-soft">Aucun projet en cours.</td></tr>
            }
          </tbody>
        </table>
      </section>

      <div class="mt-4 grid gap-4 lg:grid-cols-3">
        <section class="card p-4" aria-labelledby="comite-jalons">
          <h2 id="comite-jalons" class="mb-2 text-base font-semibold">Jalons en retard et à {{ r.days }} jours</h2>
          <ul class="divide-y divide-slate-100 text-sm">
            @for (m of r.milestones; track $index) {
              <li class="py-2"><span class="font-semibold" [class.text-red-800]="m.late">{{ date(m.date) }}@if (m.late) { · en retard }</span><span class="block"><a [routerLink]="['/admin/projets', m.projectId]" class="hover:underline">{{ m.project }}</a> : {{ m.label }}</span></li>
            } @empty { <li class="py-2 text-ink-soft">Aucun jalon sur la période.</li> }
          </ul>
        </section>
        <section class="card p-4" aria-labelledby="comite-demandes">
          <h2 id="comite-demandes" class="mb-2 text-base font-semibold">Demandes à arbitrer</h2>
          <ul class="divide-y divide-slate-100 text-sm">
            @for (q of r.requests; track q.id) {
              <li class="flex items-start gap-3 py-2"><span class="rounded-md bg-orchid-50 px-1.5 py-0.5 text-xs font-bold text-orchid-700">{{ q.score }}</span><span class="min-w-0 flex-1"><span class="block font-medium">{{ q.title }}</span><span class="block text-xs text-ink-soft">{{ q.client ?? 'Sans client' }} · valeur {{ q.value }}, urgence {{ q.urgency }}, risque {{ q.risk }}</span></span></li>
            } @empty { <li class="py-2 text-ink-soft">Aucune demande ouverte.</li> }
          </ul>
          <a routerLink="/admin" [queryParams]="{ onglet: 'arbitrage' }" class="mt-2 inline-block text-sm text-orchid underline">Ouvrir l’arbitrage</a>
        </section>
        <section class="card p-4" aria-labelledby="comite-decisions">
          <h2 id="comite-decisions" class="mb-2 text-base font-semibold">Décisions des {{ r.days }} derniers jours</h2>
          <ul class="divide-y divide-slate-100 text-sm">
            @for (d of r.decisions; track d.id) {
              <li class="py-2"><span class="text-xs text-ink-soft">{{ dayInParis(d.createdAt) }}{{ d.actor ? ' · ' + d.actor : '' }}</span><span class="block"><span class="font-medium">{{ actionLabels[d.action] }}</span> : {{ d.requestTitle }}</span>@if (d.note) { <span class="block text-xs text-ink-soft">{{ d.note }}</span> }</li>
            } @empty { <li class="py-2 text-ink-soft">Aucune décision sur la période.</li> }
          </ul>
        </section>
      </div>
    }
  `,
})
export class ProjectCommittee implements OnInit {
  private readonly api = inject(Api);
  protected readonly periods = [30, 60, 90];
  protected readonly weathers = ['SOLEIL', 'NUAGES', 'ORAGE'] as const;
  protected readonly weather = WEATHER;
  protected readonly weatherLabels = WEATHER_LABELS;
  protected readonly statusLabels = PROJECT_STATUS_LABELS;
  protected readonly statusClasses = STATUS_CLASSES;
  protected readonly alertLabels = ALERT_LABELS;
  protected readonly actionLabels = REQUEST_ACTION_LABELS;
  protected readonly euro = euros;
  protected readonly date = (iso: string) => frDate(iso.slice(0, 10));
  protected readonly truthy = Boolean;
  protected readonly dayInParis = (iso: string) => frDate(todayInParis(new Date(iso)));
  protected readonly pct = (a: number, b: number) => Math.round((a / b) * 100);

  protected readonly report = signal<CommitteeReport | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly days = signal(30);
  protected readonly pdfUrl = computed(() => this.api.committeePdfUrl(this.days()));
  protected readonly over = computed(() => {
    const t = this.report()?.totals;
    return t ? t.landing - t.budget : 0;
  });

  ngOnInit(): void {
    void this.load();
  }

  private async load(): Promise<void> {
    this.error.set(null);
    try {
      this.report.set(await this.api.committee(this.days()));
    } catch (err) {
      this.error.set(apiError(err).error);
    }
  }

  protected setDays(n: number): void {
    this.days.set(n);
    this.report.set(null);
    void this.load();
  }

  protected seg(on: boolean): string {
    const base = 'rounded-md px-2.5 py-1 text-sm font-medium transition-colors';
    return on ? `${base} bg-white text-orchid-700 shadow-sm` : `${base} text-ink-soft hover:text-ink`;
  }
}
