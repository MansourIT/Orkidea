import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { Router } from '@angular/router';
import { NgIcon } from '@ng-icons/core';
import { frDate, todayInParis } from '@shared/dates';
import { formatCents } from '@shared/factures';
import {
  CATEGORY_LABELS,
  PROJECT_KIND_LABELS,
  PROJECT_STATUS_LABELS,
  WEATHER_LABELS,
  type BudgetCategory,
  type LineView,
  type ProjectDetail,
  type ProjectInput,
  type ProjectStatus,
  type ProjectWeather,
} from '@shared/projets';
import type { Mission } from '@shared/types';
import { Api, apiError } from '../../core/api';
import { Confirm } from '../../ui/confirm-dialog';
import { SCALE_LABELS } from '@shared/arbitrage';
import { STATUS_CLASSES, WEATHER, euros } from './project-ui';

const toCents = (v: string | number) => Math.round(Number(String(v).replace(',', '.')) * 100);
const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

/** Projet : météo, avancement, budget (prévu / engagé / réel / atterrissage), courbe, dépenses, missions rattachées. */
@Component({
  selector: 'app-project-page',
  imports: [NgIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!p()) {
      <div class="card flex items-center justify-center gap-2 p-16 text-ink-soft" role="status">
        @if (loadError()) { <span class="text-red-700">{{ loadError() }}</span> } @else { <ng-icon name="lucideLoaderCircle" size="20" class="animate-spin" aria-hidden="true" /> Chargement… }
      </div>
    } @else {
      @let d = p()!;
      <div class="flex flex-wrap items-start gap-3">
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2">
            <h1 class="text-2xl font-bold sm:text-3xl">{{ d.name }}</h1>
            <span class="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold" [class]="weather[d.weather].classes"><ng-icon [name]="weather[d.weather].icon" size="14" aria-hidden="true" />{{ weatherLabels[d.weather] }}</span>
            <span class="rounded-full px-2.5 py-0.5 text-xs font-semibold" [class]="statusClasses[d.status]">{{ kindLabels[d.kind] }} · {{ statusLabels[d.status] }}</span>
          </div>
          <p class="mt-1 text-sm text-ink-soft">{{ [d.client, d.lead ? 'chef de projet ' + d.lead : null].filter(truthy).join(' · ') || 'Sans client' }} · {{ date(d.startDate) }} → {{ date(d.endDate) }}</p>
        </div>
        <button type="button" class="btn-ghost text-sm text-red-700" (click)="remove()">Supprimer</button>
      </div>

      @if (error()) { <div class="alert-error mt-4" role="alert">{{ error() }}</div> }

      <!-- Pilotage rapide -->
      <section class="card mt-4 flex flex-wrap items-end gap-x-6 gap-y-3 p-4" aria-label="Pilotage du projet">
        <div>
          <label for="pj-status" class="label">Statut</label>
          <select id="pj-status" class="input w-40 py-1.5" [value]="d.status" (change)="patch({ status: $any($event.target).value })">
            @for (s of statuses; track s) { <option [value]="s" [selected]="s === d.status">{{ statusLabels[s] }}</option> }
          </select>
        </div>
        <div>
          <span class="label" id="meteo-label">Météo</span>
          <div class="flex gap-1" role="group" aria-labelledby="meteo-label">
            @for (w of weathers; track w) {
              <button type="button" class="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-sm font-medium" [class]="d.weather === w ? weather[w].classes + ' border-current' : 'border-slate-200 bg-white text-ink-soft hover:bg-slate-50'" [attr.aria-pressed]="d.weather === w" (click)="patch({ weather: w })">
                <ng-icon [name]="weather[w].icon" size="16" aria-hidden="true" />{{ weatherLabels[w] }}
              </button>
            }
          </div>
        </div>
        <div class="min-w-56 flex-1">
          <label for="pj-progress" class="label">Avancement : {{ progress() ?? d.progress }} %</label>
          <input id="pj-progress" type="range" min="0" max="100" step="5" class="w-full accent-orchid" [value]="d.progress" (input)="progress.set(+$any($event.target).value)" (change)="patch({ progress: +$any($event.target).value })" />
        </div>
        <div><label for="pj-end" class="label">Fin prévue</label><input id="pj-end" type="date" class="input py-1.5" [value]="d.endDate" (change)="patch({ endDate: $any($event.target).value })" /></div>
        <div>
          <label for="pj-value" class="label">Valeur</label>
          <select id="pj-value" class="input w-36 py-1.5" (change)="patch({ value: scale($any($event.target).value) })">
            <option value="" [selected]="d.value == null">Non évaluée</option>
            @for (n of [1, 2, 3, 4, 5]; track n) { <option [value]="n" [selected]="d.value === n">{{ n }} – {{ valueLabels[n - 1] }}</option> }
          </select>
        </div>
        <div>
          <label for="pj-risk" class="label">Risque</label>
          <select id="pj-risk" class="input w-36 py-1.5" (change)="patch({ risk: scale($any($event.target).value) })">
            <option value="" [selected]="d.risk == null">Non évalué</option>
            @for (n of [1, 2, 3, 4, 5]; track n) { <option [value]="n" [selected]="d.risk === n">{{ n }} – {{ riskLabels[n - 1] }}</option> }
          </select>
        </div>
      </section>

      @for (a of d.alerts; track a.kind) {
        <div class="mt-3 flex items-start gap-2 rounded-xl border px-4 py-2.5 text-sm" [class]="a.kind === 'TJM_MANQUANT' || a.kind === 'HORS_BUDGET' ? 'border-amber/40 bg-amber-50 text-ink' : 'border-red-200 bg-red-50 text-red-900'" role="alert">
          <ng-icon name="lucideTriangleAlert" size="16" class="mt-0.5 shrink-0" aria-hidden="true" /> {{ a.message }}
        </div>
      }

      <!-- Indicateurs -->
      <div class="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        @for (k of kpis(); track k.label) {
          <div class="card p-4"><p class="text-xs font-medium text-ink-soft">{{ k.label }}</p><p class="mt-1 font-display text-xl font-semibold" [class]="k.tone">{{ k.value }}</p>@if (k.hint) { <p class="text-xs text-ink-soft">{{ k.hint }}</p> }</div>
        }
      </div>

      <!-- Courbe cumulée -->
      @if (chart(); as c) {
        <section class="card mt-4 p-4" aria-labelledby="courbe-titre">
          <div class="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1">
            <h2 id="courbe-titre" class="flex-1 text-base font-semibold">Budget cumulé</h2>
            <span class="flex items-center gap-1.5 text-xs text-ink-soft"><span class="h-0.5 w-4 bg-slate-400"></span>Prévu</span>
            <span class="flex items-center gap-1.5 text-xs text-ink-soft"><span class="h-1 w-4 bg-orchid"></span>Réel</span>
            <span class="flex items-center gap-1.5 text-xs text-ink-soft"><span class="w-4 border-t-2 border-dashed border-red-700"></span>Atterrissage</span>
          </div>
          <svg [attr.viewBox]="'0 0 ' + c.w + ' 220'" class="block h-auto w-full" role="img" [attr.aria-label]="c.aria">
            <line x1="40" y1="190" [attr.x2]="c.w - 10" y2="190" stroke="#ECE5F0" />
            <line x1="40" [attr.y1]="c.budgetY" [attr.x2]="c.w - 10" [attr.y2]="c.budgetY" stroke="#D8CCDF" stroke-dasharray="4 4" />
            <text x="44" [attr.y]="c.budgetY - 5" font-size="11" fill="#615667">Budget {{ euro(d.totals.budget) }}</text>
            <path [attr.d]="c.planned" fill="none" stroke="#968A9C" stroke-width="2" />
            <path [attr.d]="c.forecast" fill="none" stroke="#9E3000" stroke-width="2" stroke-dasharray="6 5" />
            <path [attr.d]="c.real" fill="none" stroke="#6B2D7B" stroke-width="3" stroke-linejoin="round" />
            @for (t of c.ticks; track t.x) { <text [attr.x]="t.x" y="210" font-size="11" fill="#615667" text-anchor="middle">{{ t.label }}</text> }
          </svg>
        </section>
      }

      <!-- Lignes budgétaires -->
      <section class="card mt-4 overflow-x-auto" aria-labelledby="lignes-titre">
        <h2 id="lignes-titre" class="px-4 pt-4 pb-2 text-base font-semibold">Lignes budgétaires</h2>
        <table class="w-full min-w-[52rem] text-sm">
          <thead class="bg-slate-50 text-right text-xs text-ink-soft">
            <tr>
              <th scope="col" class="px-4 py-2.5 text-left font-medium">Catégorie</th>
              <th scope="col" class="px-3 py-2.5 font-medium">Budget</th>
              <th scope="col" class="px-3 py-2.5 font-medium">Engagé</th>
              <th scope="col" class="px-3 py-2.5 font-medium">Réel</th>
              <th scope="col" class="px-3 py-2.5 font-medium">Reste à faire</th>
              <th scope="col" class="px-3 py-2.5 font-medium">Atterrissage</th>
              <th scope="col" class="px-4 py-2.5 font-medium">Écart</th>
            </tr>
          </thead>
          <tbody>
            @for (l of d.lines; track l.id) {
              <tr class="border-t border-slate-100 text-right">
                <td class="px-4 py-2.5 text-left">
                  <button type="button" class="flex items-center gap-1.5 text-left font-semibold text-ink" [attr.aria-expanded]="open() === l.id" (click)="open.set(open() === l.id ? null : l.id)">
                    <ng-icon name="lucideChevronRight" size="14" class="text-orchid transition-transform" [class.rotate-90]="open() === l.id" aria-hidden="true" />{{ l.label }}
                  </button>
                  <span class="block pl-5 text-xs text-ink-soft">{{ categories[l.category] }}{{ l.category === 'INTERNE' ? ' · CRA validés × TJM' : '' }}</span>
                </td>
                @if (editing() === l.id) {
                  <td class="px-2 py-2"><input class="input w-28 py-1 text-right" inputmode="decimal" aria-label="Budget en euros" [value]="l.budget / 100" #eb /></td>
                  <td class="px-2 py-2"><input class="input w-28 py-1 text-right" inputmode="decimal" aria-label="Engagé en euros" [value]="l.committed / 100" #ec /></td>
                  <td class="px-3 py-2 font-semibold text-orchid">{{ money(l.real) }}</td>
                  <td class="px-2 py-2"><input class="input w-28 py-1 text-right" inputmode="decimal" aria-label="Reste à faire en euros (vide : budget restant)" [value]="l.remaining == null ? '' : l.remaining / 100" #er /></td>
                  <td colspan="2" class="px-4 py-2">
                    <div class="flex justify-end gap-1">
                      <button type="button" class="btn-secondary px-2 py-1 text-xs" (click)="editing.set(null)">Annuler</button>
                      <button type="button" class="btn-primary px-2 py-1 text-xs" (click)="saveLine(l, eb.value, ec.value, er.value)">Enregistrer</button>
                    </div>
                  </td>
                } @else {
                  <td class="px-3 py-2.5">{{ money(l.budget) }}</td>
                  <td class="px-3 py-2.5">{{ money(l.committed) }}</td>
                  <td class="px-3 py-2.5 font-semibold text-orchid">{{ money(l.real) }}</td>
                  <td class="px-3 py-2.5">{{ money(l.landing - l.real) }}@if (l.remaining == null && !l.synthetic) { <span class="block text-[11px] text-ink-soft">auto</span> }</td>
                  <td class="px-3 py-2.5">{{ money(l.landing) }}</td>
                  <td class="px-4 py-2.5 font-semibold" [class]="l.gap > 0 ? 'text-red-800' : 'text-emerald-800'">
                    {{ l.gap > 0 ? '+' : '' }}{{ money(l.gap) }}
                    @if (!l.synthetic) {
                      <span class="ml-1 inline-flex gap-0.5 align-middle">
                        <button type="button" class="btn-ghost p-1" [attr.aria-label]="'Modifier ' + l.label" (click)="editing.set(l.id)"><ng-icon name="lucidePencil" size="13" /></button>
                        <button type="button" class="btn-ghost p-1 text-red-700" [attr.aria-label]="'Supprimer ' + l.label" (click)="deleteLine(l)"><ng-icon name="lucideTrash2" size="13" /></button>
                      </span>
                    }
                  </td>
                }
              </tr>
              @if (open() === l.id) {
                @for (s of l.sources; track $index) {
                  <tr class="bg-orchid-50/60 text-right text-xs">
                    <td class="py-2 pr-4 pl-10 text-left text-orchid-700">{{ s.label }}</td>
                    <td colspan="2" class="px-3 py-2 text-ink-soft">{{ s.basis }}</td>
                    <td class="px-3 py-2 font-semibold text-orchid-700">{{ money(s.amount) }}</td>
                    <td colspan="3"></td>
                  </tr>
                } @empty {
                  <tr class="bg-orchid-50/60 text-xs"><td colspan="7" class="py-2 pl-10 text-ink-soft">Aucun réel pour l’instant.</td></tr>
                }
              }
            }
            <tr class="border-t-2 border-slate-200 text-right font-bold">
              <td class="px-4 py-2.5 text-left">Total</td>
              <td class="px-3 py-2.5">{{ money(d.totals.budget) }}</td>
              <td class="px-3 py-2.5">{{ money(d.totals.committed) }}</td>
              <td class="px-3 py-2.5 text-orchid">{{ money(d.totals.real) }}</td>
              <td class="px-3 py-2.5">{{ money(d.totals.remaining) }}</td>
              <td class="px-3 py-2.5">{{ money(d.totals.landing) }}</td>
              <td class="px-4 py-2.5" [class]="d.totals.landing > d.totals.budget ? 'text-red-800' : 'text-emerald-800'">{{ d.totals.landing > d.totals.budget ? '+' : '' }}{{ money(d.totals.landing - d.totals.budget) }}</td>
            </tr>
          </tbody>
        </table>
        <form class="flex flex-wrap items-end gap-2 border-t border-slate-100 p-4" (submit)="$event.preventDefault(); addLine(nc.value, nl.value, nb.value)" aria-label="Nouvelle ligne budgétaire">
          <div><label for="nl-cat" class="label text-xs">Catégorie</label><select id="nl-cat" class="input py-1.5" #nc>@for (c of categoryIds; track c) { <option [value]="c">{{ categories[c] }}</option> }</select></div>
          <div class="min-w-48 flex-1"><label for="nl-label" class="label text-xs">Libellé</label><input id="nl-label" class="input py-1.5" #nl placeholder="Ex. : Prestations internes" /></div>
          <div><label for="nl-budget" class="label text-xs">Budget (€)</label><input id="nl-budget" class="input w-32 py-1.5 text-right" inputmode="decimal" #nb /></div>
          <button type="submit" class="btn-secondary py-1.5" [disabled]="busy()"><ng-icon name="lucidePlus" size="14" aria-hidden="true" /> Ajouter la ligne</button>
        </form>
      </section>

      <div class="mt-4 grid gap-4 lg:grid-cols-2">
        <!-- Dépenses -->
        <section class="card p-4" aria-labelledby="depenses-titre">
          <h2 id="depenses-titre" class="text-base font-semibold">Dépenses réelles</h2>
          <p class="mb-3 text-xs text-ink-soft">Factures fournisseurs, licences, frais. Les prestations internes viennent des CRA, sans saisie.</p>
          @if (externalLines().length) {
            <form class="grid gap-2 sm:grid-cols-2" (submit)="$event.preventDefault(); addCost(cl.value, cd.value, cla.value, cr.value, ca.value)" aria-label="Nouvelle dépense">
              <div><label for="co-line" class="label text-xs">Ligne</label><select id="co-line" class="input py-1.5" #cl>@for (l of externalLines(); track l.id) { <option [value]="l.id">{{ l.label }}</option> }</select></div>
              <div><label for="co-date" class="label text-xs">Date</label><input id="co-date" type="date" class="input py-1.5" [value]="today" #cd /></div>
              <div><label for="co-label" class="label text-xs">Libellé</label><input id="co-label" class="input py-1.5" #cla /></div>
              <div class="grid grid-cols-2 gap-2">
                <div><label for="co-ref" class="label text-xs">Référence</label><input id="co-ref" class="input py-1.5" #cr placeholder="N° facture" /></div>
                <div><label for="co-amount" class="label text-xs">Montant (€)</label><input id="co-amount" class="input py-1.5 text-right" inputmode="decimal" #ca /></div>
              </div>
              <div class="sm:col-span-2 flex justify-end"><button type="submit" class="btn-secondary py-1.5" [disabled]="busy()"><ng-icon name="lucidePlus" size="14" aria-hidden="true" /> Ajouter la dépense</button></div>
            </form>
          } @else {
            <p class="text-sm text-ink-soft">Ajoutez d’abord une ligne budgétaire autre que « Prestations internes ».</p>
          }
          @if (d.costs.length) {
            <ul class="mt-3 divide-y divide-slate-100 border-t border-slate-100 text-sm">
              @for (c of d.costs; track c.id) {
                <li class="flex items-center gap-3 py-2">
                  <span class="min-w-0 flex-1"><span class="block truncate font-medium">{{ c.label }}</span><span class="block text-xs text-ink-soft">{{ date(c.date) }}{{ c.reference ? ' · ' + c.reference : '' }} · {{ lineLabel(c.lineId) }}</span></span>
                  <span class="font-semibold">{{ money(c.amount) }}</span>
                  <button type="button" class="btn-ghost p-1 text-red-700" [attr.aria-label]="'Supprimer la dépense ' + c.label" (click)="deleteCost(c.id)"><ng-icon name="lucideTrash2" size="14" /></button>
                </li>
              }
            </ul>
          }
        </section>

        <!-- Missions rattachées -->
        <section class="card p-4" aria-labelledby="missions-titre">
          <h2 id="missions-titre" class="text-base font-semibold">Missions rattachées</h2>
          <p class="mb-3 text-xs text-ink-soft">Leurs CRA validés ou clôturés alimentent le réel « Prestations internes » (jours × TJM).</p>
          <ul class="max-h-72 space-y-1 overflow-y-auto">
            @for (m of missionChoices(); track m.id) {
              <li>
                <label class="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50">
                  <input type="checkbox" class="h-4 w-4 accent-orchid" [checked]="selected().has(m.id)" (change)="toggleMission(m.id)" />
                  <span class="min-w-0 flex-1"><span class="font-medium">{{ m.label }}</span> <span class="text-xs text-ink-soft">· {{ m.consultant }} · {{ m.client }}{{ m.tjm == null ? ' · TJM manquant' : ' · ' + m.tjm + ' €/j' }}</span></span>
                </label>
              </li>
            } @empty {
              <li class="text-sm text-ink-soft">Aucune mission.</li>
            }
          </ul>
          @if (missionsDirty()) {
            <div class="mt-3 flex justify-end gap-2">
              <button type="button" class="btn-secondary py-1.5" (click)="resetMissions()">Annuler</button>
              <button type="button" class="btn-primary py-1.5" (click)="saveMissions()" [disabled]="busy()">Enregistrer les missions</button>
            </div>
          }
        </section>
      </div>

      <div class="mt-4 grid gap-4 lg:grid-cols-2">
        <!-- Jalons -->
        <section class="card p-4" aria-labelledby="jalons-titre">
          <h2 id="jalons-titre" class="text-base font-semibold">Jalons</h2>
          <p class="mb-3 text-xs text-ink-soft">Affichés sur la feuille de route. Cochez un jalon quand il est atteint.</p>
          <ul class="divide-y divide-slate-100">
            @for (m of d.milestones; track m.id) {
              <li class="flex items-center gap-3 py-2 text-sm">
                <input type="checkbox" class="h-4 w-4 accent-orchid" [checked]="m.done" [attr.aria-label]="'Jalon atteint : ' + m.label" (change)="toggleMilestone(m.id, !m.done)" />
                <span class="min-w-0 flex-1" [class.line-through]="m.done" [class.text-ink-soft]="m.done">{{ m.label }}</span>
                <span class="text-xs" [class]="!m.done && m.date < today ? 'font-semibold text-red-800' : 'text-ink-soft'">{{ date(m.date) }}</span>
                <button type="button" class="btn-ghost p-1 text-red-700" [attr.aria-label]="'Supprimer le jalon ' + m.label" (click)="deleteMilestone(m.id)"><ng-icon name="lucideTrash2" size="14" /></button>
              </li>
            } @empty {
              <li class="py-2 text-sm text-ink-soft">Aucun jalon.</li>
            }
          </ul>
          <form class="mt-3 flex flex-wrap items-end gap-2" (submit)="$event.preventDefault(); addMilestone(ml.value, md.value); ml.value = ''" aria-label="Nouveau jalon">
            <div class="min-w-40 flex-1"><label for="ms-label" class="label text-xs">Libellé</label><input id="ms-label" class="input py-1.5" #ml placeholder="Ex. : Mise en production" /></div>
            <div><label for="ms-date" class="label text-xs">Date</label><input id="ms-date" type="date" class="input py-1.5" #md [value]="d.endDate" /></div>
            <button type="submit" class="btn-secondary py-1.5" [disabled]="busy()"><ng-icon name="lucidePlus" size="14" aria-hidden="true" /> Ajouter le jalon</button>
          </form>
        </section>

        <!-- Dépendances -->
        <section class="card p-4" aria-labelledby="dependances-titre">
          <h2 id="dependances-titre" class="text-base font-semibold">Dépend de</h2>
          <p class="mb-3 text-xs text-ink-soft">Projets qui doivent être terminés avant le démarrage de celui-ci. Un démarrage trop tôt est signalé sur la feuille de route.</p>
          <ul class="max-h-60 space-y-1 overflow-y-auto">
            @for (o of others(); track o.id) {
              <li>
                <label class="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50">
                  <input type="checkbox" class="h-4 w-4 accent-orchid" [checked]="deps().has(o.id)" (change)="toggleDep(o.id)" />
                  <span class="min-w-0 flex-1"><span class="font-medium">{{ o.name }}</span> <span class="text-xs text-ink-soft">· fin {{ date(o.endDate) }}</span></span>
                  @if (deps().has(o.id) && d.startDate <= o.endDate) { <span class="text-xs font-semibold text-red-800">démarrage trop tôt</span> }
                </label>
              </li>
            } @empty {
              <li class="text-sm text-ink-soft">Aucun autre projet.</li>
            }
          </ul>
          @if (depsDirty()) {
            <div class="mt-3 flex justify-end gap-2">
              <button type="button" class="btn-secondary py-1.5" (click)="resetDeps()">Annuler</button>
              <button type="button" class="btn-primary py-1.5" (click)="saveDeps()" [disabled]="busy()">Enregistrer les dépendances</button>
            </div>
          }
        </section>
      </div>
    }
  `,
})
export class ProjectPage implements OnInit {
  readonly id = input.required<string>();
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly confirm = inject(Confirm);

  protected readonly p = signal<ProjectDetail | null>(null);
  protected readonly loadError = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly open = signal<string | null>(null);
  protected readonly editing = signal<string | null>(null);
  protected readonly progress = signal<number | null>(null);
  protected readonly missions = signal<Mission[]>([]);
  protected readonly selected = signal<Set<string>>(new Set());
  protected readonly others = signal<{ id: string; name: string; endDate: string }[]>([]);
  protected readonly deps = signal<Set<string>>(new Set());
  protected readonly depsDirty = computed(() => {
    const cur = new Set(this.p()?.dependsOn.map((x) => x.id));
    const sel = this.deps();
    return cur.size !== sel.size || [...sel].some((id) => !cur.has(id));
  });

  protected readonly statuses: ProjectStatus[] = ['CADRAGE', 'EN_COURS', 'SUSPENDU', 'CLOS'];
  protected readonly weathers: ProjectWeather[] = ['SOLEIL', 'NUAGES', 'ORAGE'];
  protected readonly categoryIds = Object.keys(CATEGORY_LABELS) as BudgetCategory[];
  protected readonly categories = CATEGORY_LABELS;
  protected readonly statusLabels = PROJECT_STATUS_LABELS;
  protected readonly kindLabels = PROJECT_KIND_LABELS;
  protected readonly statusClasses = STATUS_CLASSES;
  protected readonly weather = WEATHER;
  protected readonly weatherLabels = WEATHER_LABELS;
  protected readonly money = formatCents;
  protected readonly euro = euros;
  protected readonly date = frDate;
  protected readonly truthy = Boolean;
  protected readonly valueLabels = SCALE_LABELS.value;
  protected readonly riskLabels = SCALE_LABELS.risk;
  protected readonly scale = (v: string) => (v ? Number(v) : null);
  protected readonly today = todayInParis();

  protected readonly kpis = computed(() => {
    const t = this.p()!.totals;
    return [
      { label: 'Budget', value: euros(t.budget), hint: '', tone: '' },
      { label: 'Engagé', value: euros(t.committed), hint: 'commandes et devis', tone: '' },
      { label: 'Réel', value: euros(t.real), hint: `${this.p()!.consumedPct} % du budget`, tone: 'text-orchid' },
      { label: 'Reste à faire', value: euros(t.remaining), hint: '', tone: '' },
      { label: 'Atterrissage', value: euros(t.landing), hint: t.landing > t.budget ? `+${euros(t.landing - t.budget)}` : 'dans le budget', tone: t.landing > t.budget ? 'text-red-800' : 'text-emerald-800' },
    ];
  });

  protected readonly externalLines = computed(() => (this.p()?.lines ?? []).filter((l) => !l.synthetic && l.category !== 'INTERNE'));

  /** Courbe en SVG : chemins calculés ici, mise à l'échelle sur le plus grand montant. */
  protected readonly chart = computed(() => {
    const d = this.p()!;
    const pts = d.curve;
    if (pts.length < 1) return null;
    const w = 760;
    const max = Math.max(d.totals.budget, d.totals.landing, ...pts.map((c) => Math.max(c.planned, c.real ?? 0, c.forecast ?? 0)), 1) * 1.1;
    const x = (i: number) => 40 + (pts.length === 1 ? 0 : (i * (w - 60)) / (pts.length - 1));
    const y = (v: number) => 190 - (v / max) * 170;
    const path = (vals: (number | null)[]) =>
      vals.map((v, i) => (v == null ? null : `${x(i).toFixed(1)} ${y(v).toFixed(1)}`)).filter(Boolean).map((s, i) => (i ? 'L' : 'M') + s).join(' ');
    const step = Math.ceil(pts.length / 12);
    const last = [...pts].reverse().find((c) => c.real != null);
    return {
      w,
      planned: path(pts.map((c) => c.planned)),
      real: path(pts.map((c) => c.real)),
      forecast: path(pts.map((c) => c.forecast)),
      budgetY: y(d.totals.budget),
      ticks: pts.map((c, i) => ({ x: x(i), label: MONTHS[Number(c.month.slice(5)) - 1] })).filter((_, i) => i % step === 0),
      aria: `Réel ${euros(last?.real ?? 0)} ; budget ${euros(d.totals.budget)} ; atterrissage ${euros(d.totals.landing)}`,
    };
  });

  protected readonly missionChoices = computed(() => {
    const client = this.p()?.clientId;
    const linked = new Set(this.p()?.missions.map((m) => m.id));
    return this.missions()
      .filter((m) => m.active || linked.has(m.id))
      .map((m) => ({ id: m.id, label: m.label, consultant: m.consultant, client: m.client, tjm: m.tjm, same: m.clientId === client }))
      .sort((a, b) => Number(b.same) - Number(a.same) || a.label.localeCompare(b.label));
  });
  protected readonly missionsDirty = computed(() => {
    const cur = new Set(this.p()?.missions.map((m) => m.id));
    const sel = this.selected();
    return cur.size !== sel.size || [...sel].some((id) => !cur.has(id));
  });

  async ngOnInit(): Promise<void> {
    try {
      const [p, missions, all] = await Promise.all([this.api.project(this.id()), this.api.missions(), this.api.roadmap()]);
      this.missions.set(missions);
      this.others.set(all.filter((x) => x.id !== this.id()).map((x) => ({ id: x.id, name: x.name, endDate: x.endDate })));
      this.set(p);
    } catch (err) {
      this.loadError.set(apiError(err).error);
    }
  }

  private set(p: ProjectDetail): void {
    this.p.set(p);
    this.selected.set(new Set(p.missions.map((m) => m.id)));
    this.deps.set(new Set(p.dependsOn.map((x) => x.id)));
    this.progress.set(null);
  }

  protected lineLabel(id: string): string {
    return this.p()?.lines.find((l) => l.id === id)?.label ?? '';
  }

  private async run(fn: () => Promise<ProjectDetail | void>): Promise<boolean> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const r = await fn();
      if (r) this.set(r);
      return true;
    } catch (err) {
      const e = apiError(err);
      this.error.set(e.details?.length ? `${e.error} : ${e.details.join(' ; ')}` : e.error);
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  protected patch(body: Partial<ProjectInput>): void {
    void this.run(() => this.api.updateProject(this.id(), body));
  }

  protected async addLine(category: string, label: string, budget: string): Promise<void> {
    const cents = toCents(budget || 0);
    if (!label.trim() || !Number.isFinite(cents) || cents < 0) {
      this.error.set('Libellé et budget (en euros) obligatoires.');
      return;
    }
    await this.run(() => this.api.addBudgetLine(this.id(), { category: category as BudgetCategory, label: label.trim(), budget: cents, committed: 0, remaining: null }));
  }

  protected async saveLine(l: LineView, budget: string, committed: string, remaining: string): Promise<void> {
    const body = { budget: toCents(budget || 0), committed: toCents(committed || 0), remaining: remaining.trim() === '' ? null : toCents(remaining) };
    if ([body.budget, body.committed, body.remaining ?? 0].some((n) => !Number.isFinite(n) || n < 0)) {
      this.error.set('Montants invalides.');
      return;
    }
    if (await this.run(() => this.api.updateBudgetLine(this.id(), l.id, body))) this.editing.set(null);
  }

  protected async deleteLine(l: LineView): Promise<void> {
    const ok = await this.confirm.ask({ title: 'Supprimer la ligne ?', message: `« ${l.label} » sera retirée du budget.`, confirmLabel: 'Supprimer', tone: 'danger' });
    if (ok) await this.run(() => this.api.deleteBudgetLine(this.id(), l.id));
  }

  protected async addCost(lineId: string, date: string, label: string, reference: string, amount: string): Promise<void> {
    const cents = toCents(amount);
    if (!label.trim() || !date || !Number.isFinite(cents) || cents <= 0) {
      this.error.set('Date, libellé et montant (en euros) obligatoires.');
      return;
    }
    await this.run(() => this.api.addProjectCost(this.id(), { lineId, date, label: label.trim(), reference: reference.trim() || null, amount: cents }));
  }

  protected async deleteCost(id: string): Promise<void> {
    await this.run(() => this.api.deleteProjectCost(this.id(), id));
  }

  protected toggleMission(id: string): void {
    this.selected.update((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  protected resetMissions(): void {
    this.selected.set(new Set(this.p()?.missions.map((m) => m.id)));
  }

  protected async saveMissions(): Promise<void> {
    await this.run(() => this.api.setProjectMissions(this.id(), [...this.selected()]));
  }

  protected async addMilestone(label: string, date: string): Promise<void> {
    if (!label.trim() || !date) {
      this.error.set('Libellé et date du jalon obligatoires.');
      return;
    }
    await this.run(() => this.api.addMilestone(this.id(), { label: label.trim(), date }));
  }

  protected async toggleMilestone(id: string, done: boolean): Promise<void> {
    await this.run(() => this.api.updateMilestone(this.id(), id, { done }));
  }

  protected async deleteMilestone(id: string): Promise<void> {
    await this.run(() => this.api.deleteMilestone(this.id(), id));
  }

  protected toggleDep(id: string): void {
    this.deps.update((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  protected resetDeps(): void {
    this.deps.set(new Set(this.p()?.dependsOn.map((x) => x.id)));
  }

  protected async saveDeps(): Promise<void> {
    await this.run(() => this.api.setDependencies(this.id(), [...this.deps()]));
  }

  protected async remove(): Promise<void> {
    const ok = await this.confirm.ask({ title: 'Supprimer le projet ?', message: 'Son budget, ses dépenses et ses jalons seront supprimés. Les missions et les CRA ne sont pas touchés.', confirmLabel: 'Supprimer le projet', tone: 'danger' });
    if (!ok) return;
    if (await this.run(() => this.api.deleteProject(this.id()).then(() => undefined))) void this.router.navigate(['/admin'], { queryParams: { onglet: 'projets' } });
  }
}
