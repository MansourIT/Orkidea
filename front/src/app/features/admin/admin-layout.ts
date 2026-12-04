import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { NgIcon } from '@ng-icons/core';
import { filter, map } from 'rxjs';
import { monthOf, todayInParis } from '@shared/dates';
import { Api } from '../../core/api';

export type AdminSection = 'cra' | 'relances' | 'projets' | 'feuille-de-route' | 'plan-de-charge' | 'arbitrage' | 'comite' | 'consultants' | 'clients' | 'missions' | 'contrats' | 'factures' | 'comptabilite' | 'parametres';

interface NavItem {
  id: AdminSection;
  label: string;
  icon: string;
}

/** Menu de l'administration, regroupé par usage. L'adresse reste /admin?onglet=… (liens existants conservés). */
export const ADMIN_NAV: { title: string; items: NavItem[] }[] = [
  {
    title: 'Pilotage',
    items: [
      { id: 'cra', label: 'CRA du mois', icon: 'lucideCalendarDays' },
      { id: 'relances', label: 'Relances', icon: 'lucideBellRing' },
    ],
  },
  {
    title: 'Projets',
    items: [
      { id: 'projets', label: 'Portefeuille', icon: 'lucideFolderKanban' },
      { id: 'feuille-de-route', label: 'Feuille de route', icon: 'lucideChartGantt' },
      { id: 'plan-de-charge', label: 'Plan de charge', icon: 'lucideUsersRound' },
      { id: 'arbitrage', label: 'Arbitrage', icon: 'lucideScale' },
      { id: 'comite', label: 'Synthèse comité', icon: 'lucidePresentation' },
    ],
  },
  {
    title: 'Référentiel',
    items: [
      { id: 'consultants', label: 'Consultants', icon: 'lucideUsers' },
      { id: 'clients', label: 'Clients', icon: 'lucideBuilding2' },
      { id: 'missions', label: 'Missions', icon: 'lucideBriefcase' },
    ],
  },
  {
    title: 'Commercial',
    items: [
      { id: 'contrats', label: 'Contrats', icon: 'lucideFileText' },
      { id: 'factures', label: 'Factures', icon: 'lucideReceipt' },
      { id: 'comptabilite', label: 'Export comptable', icon: 'lucideCalculator' },
    ],
  },
  { title: 'Configuration', items: [{ id: 'parametres', label: 'Paramètres', icon: 'lucideSettings' }] },
];

const ALL = ADMIN_NAV.flatMap((g) => g.items);
export const isAdminSection = (s: string | null | undefined): s is AdminSection => ALL.some((i) => i.id === s);
export const sectionLabel = (s: AdminSection) => ALL.find((i) => i.id === s)!.label;

/** Section active d'après l'adresse : onglet de /admin, ou page de détail (facture, contrat, modèle). */
export function sectionOf(url: string): AdminSection {
  const path = url.split(/[?#]/)[0];
  if (path.startsWith('/admin/factures/')) return 'factures';
  if (path.startsWith('/admin/projets/')) return 'projets';
  if (path.startsWith('/admin/contrats/') || path.startsWith('/admin/modeles/')) return 'contrats';
  const onglet = new URLSearchParams(url.split('?')[1]?.split('#')[0] ?? '').get('onglet');
  return isAdminSection(onglet) ? onglet : 'cra';
}

/**
 * Gabarit de l'administration : menu vertical (replié en liste déroulante sur mobile), fil d'Ariane,
 * pastilles d'action (CRA validés à clôturer, factures en retard).
 */
@Component({
  selector: 'app-admin-layout',
  imports: [RouterOutlet, RouterLink, NgIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="lg:grid lg:grid-cols-[14.5rem_minmax(0,1fr)] lg:items-start lg:gap-8 print:block">
      <!-- Mobile : bouton qui déplie le menu -->
      <div class="mb-4 lg:hidden print:hidden">
        <button
          type="button"
          class="btn-secondary w-full justify-between"
          [attr.aria-expanded]="open()"
          aria-controls="menu-admin"
          (click)="open.set(!open())"
        >
          <span class="flex items-center gap-2"><ng-icon name="lucideMenu" size="16" aria-hidden="true" /> Administration · {{ label() }}</span>
          <ng-icon [name]="open() ? 'lucideChevronUp' : 'lucideChevronDown'" size="16" aria-hidden="true" />
        </button>
      </div>

      <nav
        id="menu-admin"
        aria-label="Menu d’administration"
        class="mb-5 rounded-2xl border border-slate-200 bg-white p-3 lg:sticky lg:top-20 lg:mb-0 lg:block print:!hidden"
        [class.hidden]="!open()"
      >
        @for (g of nav; track g.title) {
          <div class="mb-3 last:mb-0">
            <p class="px-2.5 pb-1 text-[11px] font-semibold tracking-wide text-ink-soft uppercase">{{ g.title }}</p>
            <ul class="flex flex-col gap-0.5">
              @for (i of g.items; track i.id) {
                <li>
                  <a
                    [routerLink]="['/admin']"
                    [queryParams]="{ onglet: i.id === 'cra' ? null : i.id }"
                    [attr.aria-current]="active() === i.id ? 'page' : null"
                    class="flex min-h-10 items-center gap-2.5 rounded-lg px-2.5 text-sm transition-colors"
                    [class]="active() === i.id ? 'bg-orchid-50 font-semibold text-orchid-700' : 'font-medium text-ink hover:bg-slate-50'"
                    (click)="open.set(false)"
                  >
                    <ng-icon [name]="i.icon" size="17" aria-hidden="true" />
                    <span class="flex-1">{{ i.label }}</span>
                    @if (badge(i.id); as b) {
                      <span class="rounded-full px-1.5 py-0.5 text-[11px] leading-none font-bold" [class]="b.tone" [title]="b.title">
                        {{ b.text }}<span class="sr-only"> : {{ b.title }}</span>
                      </span>
                    }
                  </a>
                </li>
              }
            </ul>
          </div>
        }
        <div class="mt-3 border-t border-slate-100 pt-3">
          <a routerLink="/" class="flex min-h-10 items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium text-ink hover:bg-slate-50">
            <ng-icon name="lucidePencil" size="17" aria-hidden="true" /> Mon CRA
          </a>
        </div>
      </nav>

      <div class="min-w-0">
        <nav aria-label="Fil d’Ariane" class="mb-2 hidden text-sm text-ink-soft lg:block print:hidden">
          <ol class="flex items-center gap-1.5">
            <li>Administration</li>
            <li aria-hidden="true">›</li>
            <li>
              @if (detail()) {
                <a class="hover:text-orchid hover:underline" [routerLink]="['/admin']" [queryParams]="{ onglet: active() }">{{ label() }}</a>
              } @else {
                <span class="font-medium text-ink" aria-current="page">{{ label() }}</span>
              }
            </li>
          </ol>
        </nav>
        <router-outlet />
      </div>
    </div>
  `,
})
export class AdminLayout {
  private readonly router = inject(Router);
  private readonly api = inject(Api);
  protected readonly nav = ADMIN_NAV;
  protected readonly open = signal(false);

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );
  protected readonly active = computed(() => sectionOf(this.url()));
  protected readonly label = computed(() => sectionLabel(this.active()));
  protected readonly detail = computed(() => /^\/admin\/(factures|contrats|modeles|projets)\//.test(this.url()));

  private readonly toClose = signal(0);
  private readonly overdue = signal(0);

  constructor() {
    void this.loadBadges();
  }

  protected badge(id: AdminSection): { text: string; title: string; tone: string } | null {
    if (id === 'cra' && this.toClose()) {
      const n = this.toClose();
      return { text: String(n), title: `${n} CRA validé${n > 1 ? 's' : ''} à clôturer`, tone: 'bg-amber text-ink' };
    }
    if (id === 'factures' && this.overdue()) {
      const n = this.overdue();
      return { text: `${n} en retard`, title: `${n} facture${n > 1 ? 's' : ''} en retard de paiement`, tone: 'bg-red-50 text-red-800' };
    }
    return null;
  }

  /** Pastilles indicatives : une erreur de chargement les masque simplement. */
  private async loadBadges(): Promise<void> {
    const [board, invoices] = await Promise.allSettled([this.api.board(monthOf(todayInParis())), this.api.invoices()]);
    if (board.status === 'fulfilled') this.toClose.set(board.value.rows.filter((r) => r.status === 'VALIDE').length);
    if (invoices.status === 'fulfilled') this.overdue.set(invoices.value.filter((i) => i.overdue).length);
  }
}
