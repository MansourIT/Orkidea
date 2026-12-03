import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { NgIcon } from '@ng-icons/core';
import { addMonths, frDate, monthOf, parisDateTime, todayInParis } from '@shared/dates';
import { QUADRANT_LABELS, REQUEST_ACTION_LABELS, REQUEST_STATUS_LABELS, SCALE_LABELS, quadrant, type ProjectRequest, type Quadrant, type RequestEvent, type RequestStatus } from '@shared/arbitrage';
import type { ProjectSummary } from '@shared/projets';
import type { Client } from '@shared/types';
import { Api, apiError } from '../../core/api';
import { euros } from './project-ui';

const REQUEST_CLASSES: Record<RequestStatus, string> = {
  NOUVELLE: 'bg-sky-50 text-sky-800',
  A_L_ETUDE: 'bg-amber-50 text-amber-900',
  ACCEPTEE: 'bg-emerald-50 text-emerald-800',
  REFUSEE: 'bg-slate-100 text-slate-700',
};
const QUADRANT_CLASSES: Record<Quadrant, string> = {
  PRIORITAIRE: 'bg-emerald-50/70',
  A_SECURISER: 'bg-amber-50/70',
  GAINS_RAPIDES: 'bg-sky-50/60',
  A_QUESTIONNER: 'bg-red-50/60',
};

interface Dot { id: string; label: string; kind: 'projet' | 'demande'; link: unknown[] | null; title: string }

/** Arbitrage : matrice valeur / risque (projets et demandes ouvertes), demandes de projets à décider. */
@Component({
  selector: 'app-project-arbitrage',
  imports: [NgIcon, RouterLink, ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (error()) { <div class="alert-error mb-4" role="alert">{{ error() }}</div> }

    <!-- Matrice valeur / risque -->
    <section class="card p-4" aria-labelledby="matrice-titre">
      <div class="mb-3 flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 id="matrice-titre" class="flex-1 text-base font-semibold">Matrice valeur / risque</h2>
        <span class="flex items-center gap-1.5 text-xs text-ink-soft"><span class="h-3 w-3 rounded-full bg-orchid"></span>Projet</span>
        <span class="flex items-center gap-1.5 text-xs text-ink-soft"><span class="h-3 w-3 rounded-full border-2 border-amber bg-white"></span>Demande ouverte</span>
        @if (unrated() > 0) { <a routerLink="/admin" [queryParams]="{ onglet: 'projets' }" class="text-xs text-orchid underline">{{ unrated() }} projet{{ unrated() > 1 ? 's' : '' }} sans valeur ni risque</a> }
      </div>
      <div class="overflow-x-auto">
        <div class="grid min-w-[40rem] grid-cols-[2.5rem_repeat(5,minmax(0,1fr))] gap-1" role="table" aria-label="Projets et demandes par valeur (lignes) et risque (colonnes)">
          <div role="row" class="contents">
            <span role="columnheader" class="text-[11px] text-ink-soft"></span>
            @for (r of scale; track r) { <span role="columnheader" class="pb-1 text-center text-[11px] font-semibold text-ink-soft">Risque {{ r }}<span class="block font-normal">{{ riskLabels[r - 1] }}</span></span> }
          </div>
          @for (v of valuesDesc; track v) {
            <div role="row" class="contents">
              <span role="rowheader" class="flex items-center justify-center text-[11px] font-semibold text-ink-soft [writing-mode:vertical-rl] rotate-180" [title]="'Valeur ' + v + ' : ' + valueLabels[v - 1]">Valeur {{ v }}</span>
              @for (r of scale; track r) {
                <div role="cell" class="min-h-20 rounded-lg p-1.5" [class]="quadrantClass(v, r)" [attr.aria-label]="'Valeur ' + v + ', risque ' + r + ' : ' + cell(v, r).length + ' élément(s)'">
                  <ul class="flex flex-wrap gap-1">
                    @for (d of cell(v, r); track d.id) {
                      <li>
                        @if (d.kind === 'projet') {
                          <a [routerLink]="d.link" [title]="d.title" class="inline-flex max-w-36 items-center truncate rounded-full bg-orchid px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-orchid-600">{{ d.label }}</a>
                        } @else {
                          <span [title]="d.title" class="inline-flex max-w-36 items-center truncate rounded-full border-2 border-amber bg-white px-2 py-0.5 text-[11px] font-semibold text-ink">{{ d.label }}<span class="sr-only"> (demande)</span></span>
                        }
                      </li>
                    }
                  </ul>
                </div>
              }
            </div>
          }
        </div>
      </div>
      <ul class="mt-3 grid gap-1 text-xs text-ink-soft sm:grid-cols-2">
        @for (q of quadrants; track q.id) { <li class="flex items-center gap-2"><span class="h-3 w-5 rounded" [class]="q.classes + ' ring-1 ring-inset ring-black/5'"></span>{{ q.label }}</li> }
      </ul>
    </section>

    <!-- Demandes -->
    <section class="card mt-4 overflow-hidden" aria-labelledby="demandes-titre">
      <div class="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
        <h2 id="demandes-titre" class="flex-1 text-base font-semibold">Demandes de projets <span class="text-sm font-normal text-ink-soft">· {{ openCount() }} à arbitrer</span></h2>
        <button type="button" class="btn-primary py-1.5" (click)="creating.set(!creating())" [attr.aria-expanded]="creating()"><ng-icon name="lucidePlus" size="16" aria-hidden="true" /> Nouvelle demande</button>
      </div>

      @if (creating()) {
        <form [formGroup]="form" (ngSubmit)="create()" class="grid gap-3 border-b border-slate-100 bg-slate-50/60 p-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Nouvelle demande" novalidate>
          <div class="sm:col-span-2"><label for="rq-title" class="label">Intitulé</label><input id="rq-title" class="input" formControlName="title" /></div>
          <div><label for="rq-client" class="label">Client</label><select id="rq-client" class="input" formControlName="clientId"><option value="">—</option>@for (c of clients(); track c.id) { <option [value]="c.id">{{ c.name }}</option> }</select></div>
          <div><label for="rq-requester" class="label">Demandeur</label><input id="rq-requester" class="input" formControlName="requester" placeholder="Nom, service" /></div>
          <div><label for="rq-budget" class="label">Budget estimé (€)</label><input id="rq-budget" class="input" inputmode="decimal" formControlName="budget" /></div>
          <div><label for="rq-start" class="label">Démarrage souhaité</label><input id="rq-start" type="date" class="input" formControlName="wishedStart" /></div>
          @for (f of scoreFields; track f.key) {
            <div>
              <label [for]="'rq-' + f.key" class="label">{{ f.label }}</label>
              <select [id]="'rq-' + f.key" class="input" [formControlName]="f.key">@for (n of scale; track n) { <option [ngValue]="n">{{ n }} – {{ f.labels[n - 1] }}</option> }</select>
            </div>
          }
          <div class="sm:col-span-2 lg:col-span-3"><label for="rq-desc" class="label">Description</label><input id="rq-desc" class="input" formControlName="description" placeholder="Besoin, bénéfice attendu" /></div>
          <div class="flex items-end justify-end gap-2"><button type="button" class="btn-secondary" (click)="creating.set(false)">Annuler</button><button type="submit" class="btn-primary" [disabled]="busy()">Enregistrer</button></div>
        </form>
      }

      <ul class="divide-y divide-slate-100">
        @for (r of requests(); track r.id) {
          <li class="flex flex-wrap items-start gap-3 px-4 py-3">
            <span class="flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-lg font-display text-sm font-bold" [class]="scoreClass(r.score)" [title]="'Score de priorité : ' + r.score + ' / 100'">{{ r.score }}<span class="sr-only"> sur 100</span></span>
            <div class="min-w-56 flex-1">
              <p class="font-semibold text-ink">{{ r.title }} <span class="ml-1 rounded-full px-2 py-0.5 align-middle text-[11px] font-semibold" [class]="statusClasses[r.status]">{{ statusLabels[r.status] }}</span></p>
              <p class="text-xs text-ink-soft">{{ [r.client, r.requester, r.kind === 'RUN' ? 'Run' : 'Build', r.estimatedBudget ? euro(r.estimatedBudget) : null, r.wishedStart ? 'dès le ' + date(r.wishedStart) : null].filter(truthy).join(' · ') }}</p>
              <p class="text-xs text-ink-soft">Valeur {{ r.value }} · urgence {{ r.urgency }} · risque {{ r.risk }}@if (r.description) { · {{ r.description }} }</p>
              @if (r.decisionNote) { <p class="mt-1 text-xs"><span class="font-semibold">Décision :</span> {{ r.decisionNote }}</p> }
              @if (acting()?.id === r.id) {
                <form class="mt-2 flex flex-wrap items-end gap-2" (submit)="$event.preventDefault(); confirm(r, $any($event.target))" [attr.aria-label]="acting()!.mode === 'accept' ? 'Accepter la demande' : 'Refuser la demande'">
                  @if (acting()!.mode === 'accept') {
                    <div><label [for]="'acc-start-' + r.id" class="label text-xs">Début du projet</label><input name="start" [id]="'acc-start-' + r.id" type="date" class="input py-1.5" [value]="r.wishedStart ?? today" /></div>
                    <div><label [for]="'acc-end-' + r.id" class="label text-xs">Fin prévue</label><input name="end" [id]="'acc-end-' + r.id" type="date" class="input py-1.5" [value]="defaultEnd(r)" /></div>
                  }
                  <div class="min-w-48 flex-1"><label [for]="'note-' + r.id" class="label text-xs">{{ acting()!.mode === 'accept' ? 'Commentaire (facultatif)' : 'Motif du refus' }}</label><input name="note" [id]="'note-' + r.id" class="input py-1.5" /></div>
                  <button type="button" class="btn-secondary py-1.5" (click)="acting.set(null)">Annuler</button>
                  <button type="submit" class="py-1.5" [class]="acting()!.mode === 'accept' ? 'btn-primary' : 'btn bg-red-700 text-white hover:bg-red-800'" [disabled]="busy()">{{ acting()!.mode === 'accept' ? 'Créer le projet' : 'Refuser' }}</button>
                </form>
              }
            </div>
            <div class="flex flex-wrap items-center gap-1.5">
              @switch (r.status) {
                @case ('ACCEPTEE') { @if (r.projectId) { <a [routerLink]="['/admin/projets', r.projectId]" class="btn-secondary py-1.5 text-sm">Voir le projet</a> } }
                @case ('REFUSEE') { <button type="button" class="btn-ghost py-1.5 text-sm" (click)="decide(r, 'NOUVELLE')">Rouvrir</button> <button type="button" class="btn-ghost p-1.5 text-red-700" [attr.aria-label]="'Supprimer la demande ' + r.title" (click)="remove(r)"><ng-icon name="lucideTrash2" size="15" /></button> }
                @default {
                  @if (r.status === 'NOUVELLE') { <button type="button" class="btn-ghost py-1.5 text-sm" (click)="decide(r, 'A_L_ETUDE')">Mettre à l’étude</button> }
                  <button type="button" class="btn-secondary py-1.5 text-sm" (click)="acting.set({ id: r.id, mode: 'refuse' })">Refuser…</button>
                  <button type="button" class="btn-primary py-1.5 text-sm" (click)="acting.set({ id: r.id, mode: 'accept' })">Accepter…</button>
                }
              }
            </div>
          </li>
        } @empty {
          <li class="px-4 py-10 text-center text-sm text-ink-soft">Aucune demande. Saisissez les besoins exprimés par les clients pour les comparer avant de lancer un projet.</li>
        }
      </ul>
      <p class="border-t border-slate-100 px-4 py-2.5 text-xs text-ink-soft">Score de priorité sur 100 : valeur 50 %, urgence 30 %, faible risque 20 %. Accepter crée le projet en cadrage, avec le budget estimé.</p>
    </section>

    <!-- Historique -->
    <section class="card mt-4 p-4" aria-labelledby="historique-titre">
      <h2 id="historique-titre" class="mb-2 text-base font-semibold">Historique des arbitrages</h2>
      <ol class="divide-y divide-slate-100 text-sm">
        @for (e of history(); track e.id) {
          <li class="flex flex-wrap items-baseline gap-x-3 py-2">
            <span class="w-36 shrink-0 text-xs text-ink-soft">{{ when(e.createdAt) }}</span>
            <span class="min-w-0 flex-1"><span class="font-medium">{{ actionLabels[e.action] }}</span> : {{ e.requestTitle }}@if (e.note) { <span class="text-ink-soft"> – {{ e.note }}</span> }@if (e.projectId) { · <a [routerLink]="['/admin/projets', e.projectId]" class="text-orchid underline">projet</a> }</span>
            @if (e.actor) { <span class="text-xs text-ink-soft">{{ e.actor }}</span> }
          </li>
        } @empty {
          <li class="py-2 text-ink-soft">Aucune décision pour l’instant.</li>
        }
      </ol>
      @if (history().length >= historyLimit()) {
        <button type="button" class="btn-ghost mt-2 text-sm" (click)="more()">Afficher plus</button>
      }
    </section>
  `,
})
export class ProjectArbitrage implements OnInit {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  protected readonly today = todayInParis();
  protected readonly scale = [1, 2, 3, 4, 5];
  protected readonly valuesDesc = [5, 4, 3, 2, 1];
  protected readonly valueLabels = SCALE_LABELS.value;
  protected readonly riskLabels = SCALE_LABELS.risk;
  protected readonly statusLabels = REQUEST_STATUS_LABELS;
  protected readonly statusClasses = REQUEST_CLASSES;
  protected readonly euro = euros;
  protected readonly date = frDate;
  protected readonly truthy = Boolean;
  protected readonly quadrants = (Object.keys(QUADRANT_LABELS) as Quadrant[]).map((id) => ({ id, label: QUADRANT_LABELS[id], classes: QUADRANT_CLASSES[id] }));
  protected readonly scoreFields = [
    { key: 'value' as const, label: 'Valeur', labels: SCALE_LABELS.value },
    { key: 'urgency' as const, label: 'Urgence', labels: SCALE_LABELS.value },
    { key: 'risk' as const, label: 'Risque', labels: SCALE_LABELS.risk },
  ];

  protected readonly requests = signal<ProjectRequest[]>([]);
  protected readonly history = signal<RequestEvent[]>([]);
  protected readonly historyLimit = signal(20);
  protected readonly actionLabels = REQUEST_ACTION_LABELS;
  protected readonly when = parisDateTime;
  protected readonly projects = signal<ProjectSummary[]>([]);
  protected readonly clients = signal<Client[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly creating = signal(false);
  protected readonly acting = signal<{ id: string; mode: 'accept' | 'refuse' } | null>(null);

  protected readonly form = inject(NonNullableFormBuilder).group({
    title: ['', [Validators.required, Validators.maxLength(120)]],
    clientId: [''],
    requester: [''],
    budget: [''],
    wishedStart: [''],
    value: [3],
    urgency: [3],
    risk: [3],
    description: [''],
  });

  protected readonly openCount = computed(() => this.requests().filter((r) => r.status === 'NOUVELLE' || r.status === 'A_L_ETUDE').length);
  protected readonly unrated = computed(() => this.projects().filter((p) => p.status !== 'CLOS' && (p.value == null || p.risk == null)).length);

  /** Points de la matrice : projets non clos évalués et demandes ouvertes. */
  private readonly dots = computed(() => {
    const map = new Map<string, Dot[]>();
    const put = (v: number, r: number, d: Dot) => map.set(`${v}-${r}`, [...(map.get(`${v}-${r}`) ?? []), d]);
    for (const p of this.projects()) {
      if (p.status === 'CLOS' || p.value == null || p.risk == null) continue;
      put(p.value, p.risk, { id: p.id, label: p.name, kind: 'projet', link: ['/admin/projets', p.id], title: `Projet ${p.name} · valeur ${p.value}, risque ${p.risk}` });
    }
    for (const r of this.requests()) {
      if (r.status !== 'NOUVELLE' && r.status !== 'A_L_ETUDE') continue;
      put(r.value, r.risk, { id: r.id, label: r.title, kind: 'demande', link: null, title: `Demande ${r.title} · score ${r.score} / 100` });
    }
    return map;
  });

  async ngOnInit(): Promise<void> {
    try {
      const [requests, projects, clients, history] = await Promise.all([this.api.projectRequests(), this.api.projects(), this.api.clients(), this.api.requestHistory(this.historyLimit())]);
      this.requests.set(requests);
      this.history.set(history);
      this.projects.set(projects);
      this.clients.set(clients);
    } catch (err) {
      this.error.set(apiError(err).error);
    }
  }

  protected cell(value: number, risk: number): Dot[] {
    return this.dots().get(`${value}-${risk}`) ?? [];
  }

  protected quadrantClass(value: number, risk: number): string {
    return QUADRANT_CLASSES[quadrant(value, risk)];
  }

  protected scoreClass(score: number): string {
    return score >= 70 ? 'bg-emerald-50 text-emerald-800' : score >= 45 ? 'bg-amber-50 text-amber-900' : 'bg-slate-100 text-slate-700';
  }

  protected defaultEnd(r: ProjectRequest): string {
    return `${addMonths(monthOf(r.wishedStart ?? this.today), 6)}-28`;
  }

  private async refresh(): Promise<void> {
    const [requests, history] = await Promise.all([this.api.projectRequests(), this.api.requestHistory(this.historyLimit())]);
    this.requests.set(requests);
    this.history.set(history);
  }

  protected async more(): Promise<void> {
    this.historyLimit.update((n) => n + 50);
    try {
      this.history.set(await this.api.requestHistory(this.historyLimit()));
    } catch (err) {
      this.error.set(apiError(err).error);
    }
  }

  private async run(fn: () => Promise<unknown>): Promise<boolean> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await fn();
      return true;
    } catch (err) {
      const e = apiError(err);
      this.error.set(e.details?.length ? `${e.error} : ${e.details.join(' ; ')}` : e.error);
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  async create(): Promise<void> {
    const v = this.form.getRawValue();
    const budget = Math.round(Number((v.budget || '0').replace(',', '.').replace(/\s/g, '')) * 100);
    if (this.form.invalid || !Number.isFinite(budget) || budget < 0) {
      this.error.set('Intitulé obligatoire, budget en euros.');
      return;
    }
    const ok = await this.run(async () => {
      await this.api.createProjectRequest({
        title: v.title.trim(), clientId: v.clientId || null, requester: v.requester.trim() || null, description: v.description.trim() || null,
        estimatedBudget: budget, wishedStart: v.wishedStart || null, value: Number(v.value), urgency: Number(v.urgency), risk: Number(v.risk),
      });
      await this.refresh();
    });
    if (ok) {
      this.creating.set(false);
      this.form.reset();
    }
  }

  protected async decide(r: ProjectRequest, status: 'NOUVELLE' | 'A_L_ETUDE'): Promise<void> {
    await this.run(async () => {
      await this.api.decideProjectRequest(r.id, status);
      await this.refresh();
    });
  }

  protected async confirm(r: ProjectRequest, form: HTMLFormElement): Promise<void> {
    const field = (name: string) => (form.elements.namedItem(name) as HTMLInputElement | null)?.value ?? '';
    const note = field('note');
    const start = field('start');
    const end = field('end');
    const mode = this.acting()?.mode;
    if (mode === 'refuse') {
      if (!note.trim()) {
        this.error.set('Indiquez le motif du refus.');
        return;
      }
      if (await this.run(async () => { await this.api.decideProjectRequest(r.id, 'REFUSEE', note.trim()); await this.refresh(); })) this.acting.set(null);
      return;
    }
    if (!start || !end || end < start) {
      this.error.set('Dates du projet invalides.');
      return;
    }
    let projectId = '';
    const ok = await this.run(async () => {
      projectId = (await this.api.acceptProjectRequest(r.id, { startDate: start, endDate: end, note: note.trim() || null })).projectId;
    });
    if (ok) void this.router.navigate(['/admin/projets', projectId]);
  }

  protected async remove(r: ProjectRequest): Promise<void> {
    await this.run(async () => {
      await this.api.deleteProjectRequest(r.id);
      await this.refresh();
    });
  }
}
