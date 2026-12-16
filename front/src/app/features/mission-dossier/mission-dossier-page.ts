import { Dialog } from '@angular/cdk/dialog';
import { Overlay } from '@angular/cdk/overlay';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { NgIcon } from '@ng-icons/core';
import { formatEuros } from '@shared/contrats/nombres';
import { frDate, monthName } from '@shared/dates';
import { INVOICE_STATUS_LABELS, formatCents } from '@shared/factures';
import type { MissionDossier, MissionStepState, TodoItem } from '@shared/suivi';
import { CONTRACT_STATUS_LABELS, STATUS_LABELS } from '@shared/types';
import { Api, apiError } from '../../core/api';
import { MissionDrawer, type MissionDrawerData } from '../admin/mission-drawer';
import { openGenerateContract } from '../contracts/contract-list';
import { signatureStatusText } from '../contracts/signature-request-form';

const STEP_STYLE: Record<MissionStepState, { dot: string; icon: string; label: string }> = {
  FAIT: { dot: 'border-orchid bg-orchid text-white', icon: 'lucideCircleCheck', label: 'fait' },
  EN_COURS: { dot: 'border-orchid bg-white text-orchid ring-4 ring-orchid-100', icon: 'lucideHourglass', label: 'en cours' },
  A_FAIRE: { dot: 'border-amber bg-amber-50 text-amber-800', icon: 'lucideCircleAlert', label: 'à faire' },
  A_VENIR: { dot: 'border-dashed border-slate-300 bg-white text-slate-400', icon: 'lucideCircleDashed', label: 'à venir' },
};

/** Dossier de mission : où en est la mission, de la création à la facture, et la prochaine action à faire. */
@Component({
  selector: 'app-mission-dossier-page',
  imports: [NgIcon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (loadError()) {
      <div class="alert-error" role="alert">{{ loadError() }}</div>
    } @else if (dossier(); as d) {
      <div class="mb-5 flex flex-wrap items-start gap-3">
        <a routerLink="/admin" [queryParams]="{ onglet: 'missions' }" class="btn-ghost -ml-2 px-2 text-sm"><ng-icon name="lucideChevronLeft" size="16" aria-hidden="true" /> Missions</a>
        <div class="min-w-0 flex-1">
          <p class="text-xs font-semibold tracking-wide text-orchid uppercase">Dossier de mission</p>
          <h1 class="text-2xl font-bold text-balance">{{ d.mission.label }}</h1>
          <p class="text-sm text-ink-soft">
            {{ d.mission.client }} · {{ d.mission.consultant }} · {{ period() }}@if (d.mission.tjm !== null) { · <span class="tabular-nums">{{ euros(d.mission.tjm) }} € HT / jour</span> }
            @if (!d.mission.active) { · <span class="font-medium text-ink">désactivée</span> }
          </p>
        </div>
        <button type="button" class="btn-secondary py-1.5 text-sm" (click)="editMission()" [disabled]="busy()"><ng-icon name="lucidePencil" size="14" aria-hidden="true" /> Modifier la mission</button>
      </div>

      @if (error()) { <div class="alert-error mb-4" role="alert">{{ error() }}</div> }

      <!-- Frise des étapes -->
      <ol class="card mb-4 grid grid-cols-3 gap-y-5 p-5 md:grid-cols-6" aria-label="Avancement de la mission">
        @for (s of d.steps; track s.id; let i = $index) {
          <li class="relative flex flex-col items-center gap-1.5 px-1 text-center">
            @if (i > 0) { <span class="absolute top-4 right-1/2 hidden h-0.5 w-full -translate-y-1/2 md:block" [class]="s.state === 'A_VENIR' ? 'bg-slate-200' : 'bg-orchid-200'" aria-hidden="true"></span> }
            <span class="relative z-10 flex h-8 w-8 items-center justify-center rounded-full border-2" [class]="style[s.state].dot">
              <ng-icon [name]="style[s.state].icon" size="15" aria-hidden="true" />
            </span>
            <span class="text-xs font-semibold text-ink">{{ s.label }}<span class="sr-only"> : </span></span>
            <span class="text-[11px] leading-tight text-ink-soft">{{ s.detail }}<span class="sr-only"> ({{ style[s.state].label }})</span></span>
          </li>
        }
      </ol>

      <!-- Prochaine action -->
      @if (d.next; as n) {
        <div class="alert-info mb-4 flex flex-wrap items-center gap-3">
          <ng-icon name="lucideInfo" size="18" class="shrink-0 text-orchid" aria-hidden="true" />
          <p class="min-w-0 flex-1 text-sm"><span class="font-semibold">Prochaine action :</span> {{ n.title }}.</p>
          <button type="button" class="btn-primary py-1.5 text-sm" (click)="act(n)" [disabled]="busy()">{{ n.actionLabel }}</button>
        </div>
      } @else if (d.mission.active) {
        <p class="alert-success mb-4 flex items-center gap-2 text-sm"><ng-icon name="lucideCircleCheck" size="16" aria-hidden="true" /> Mission à jour : rien à faire pour l’instant.</p>
      }

      <div class="grid gap-4 lg:grid-cols-3">
        <!-- Contrat -->
        <section class="card flex flex-col gap-3 p-4" aria-labelledby="d-contrat">
          <div class="flex items-center justify-between gap-2">
            <h2 id="d-contrat" class="font-semibold">Contrat</h2>
            @if (d.contract; as k) { <span class="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-ink">{{ contractLabels[k.status] }}</span> }
          </div>
          @if (d.contract; as k) {
            <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
              <dt class="text-ink-soft">Numéro</dt><dd class="tabular-nums">{{ k.number ?? 'attribué à l’émission' }}</dd>
              <dt class="text-ink-soft">Modèle</dt><dd class="truncate">{{ k.template }}</dd>
              @if (k.signedOn) { <dt class="text-ink-soft">Signé le</dt><dd>{{ day(k.signedOn) }}</dd> }
            </dl>
            @if (k.status === 'ENVOYE' && k.signature; as s) { <p class="text-xs text-ink-soft">{{ signatureText(s) }}</p> }
            <a class="btn-secondary mt-auto self-start py-1.5 text-sm" [routerLink]="['/admin/contrats', k.id]">Ouvrir le contrat</a>
          } @else {
            <p class="text-sm text-ink-soft">Aucun contrat pour cette mission.</p>
            <button type="button" class="btn-secondary mt-auto self-start py-1.5 text-sm" (click)="generate()" [disabled]="!d.mission.active"><ng-icon name="lucideFileText" size="14" aria-hidden="true" /> Générer le contrat</button>
          }
        </section>

        <!-- Accès du consultant -->
        <section class="card flex flex-col gap-3 p-4" aria-labelledby="d-acces">
          <div class="flex items-center justify-between gap-2">
            <h2 id="d-acces" class="font-semibold">Accès du consultant</h2>
            @if (d.access.lastLoginAt) { <ng-icon name="lucideUserCheck" size="18" class="text-emerald-700" aria-hidden="true" /> }
          </div>
          <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
            <dt class="text-ink-soft">Email</dt><dd class="truncate">{{ d.access.email }}</dd>
            <dt class="text-ink-soft">Invitation</dt>
            <dd>{{ d.access.invitedAt ? 'envoyée le ' + day(d.access.invitedAt) : d.access.inviteOnSignature ? 'à la signature du contrat' : 'pas encore envoyée' }}</dd>
            <dt class="text-ink-soft">Connexion</dt><dd>{{ d.access.lastLoginAt ? 'le ' + day(d.access.lastLoginAt) : 'jamais' }}</dd>
          </dl>
          @if (d.mission.active) {
            <div class="mt-auto flex flex-wrap gap-2">
              <button type="button" class="btn-secondary py-1.5 text-sm" (click)="invite('maintenant')" [disabled]="busy()">
                <ng-icon name="lucideSend" size="14" aria-hidden="true" /> {{ d.access.invitedAt ? 'Renvoyer l’invitation' : 'Inviter maintenant' }}
              </button>
              @if (!d.access.invitedAt && !d.access.lastLoginAt && !d.access.inviteOnSignature && d.contract?.status !== 'SIGNE') {
                <button type="button" class="btn-ghost py-1.5 text-sm" (click)="invite('signature')" [disabled]="busy()">À la signature du contrat</button>
              }
            </div>
          }
        </section>

        <!-- CRA -->
        <section class="card flex flex-col gap-3 p-4" aria-labelledby="d-cra">
          <h2 id="d-cra" class="font-semibold">CRA</h2>
          @if (d.timesheets.length) {
            <ul class="space-y-1 text-sm">
              @for (t of d.timesheets.slice(0, 6); track t.month) {
                <li class="flex items-baseline justify-between gap-2">
                  <span class="capitalize">{{ month(t.month) }}</span>
                  <span class="text-ink-soft tabular-nums">{{ t.status ? timesheetLabels[t.status] : 'pas commencé' }}@if (t.days) { · {{ t.days }} j }</span>
                </li>
              }
            </ul>
            <p class="mt-auto text-xs text-ink-soft">Validation : {{ d.mission.clientValidation ? 'par ' + (d.mission.validatorName ?? 'le client') : 'par l’administration' }}.</p>
          } @else {
            <p class="text-sm text-ink-soft">La mission démarre le {{ day(d.mission.startDate) }}.</p>
          }
        </section>
      </div>

      <div class="mt-4 grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <!-- Factures -->
        <section class="card overflow-hidden" aria-labelledby="d-factures">
          <div class="flex items-center justify-between gap-2 px-4 pt-4">
            <h2 id="d-factures" class="font-semibold">Factures</h2>
            <a class="text-xs font-medium text-orchid hover:underline" routerLink="/admin" [queryParams]="{ onglet: 'factures' }">Onglet Factures</a>
          </div>
          @if (d.billableMonth; as bm) {
            <div class="mx-4 mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-orchid-50 px-3 py-2 text-sm">
              <span class="min-w-0 flex-1">Le CRA de {{ month(bm) }} est validé : la facture est prête à être générée.</span>
              <button type="button" class="btn-primary py-1.5 text-sm" (click)="generateInvoice(bm)" [disabled]="busy()"><ng-icon name="lucideReceipt" size="14" aria-hidden="true" /> Générer la facture</button>
            </div>
          }
          @if (d.invoices.length) {
            <table class="mt-2 w-full text-sm">
              <thead class="text-left text-xs text-ink-soft"><tr><th scope="col" class="px-4 py-2 font-medium">Mois</th><th scope="col" class="px-4 py-2 font-medium">Numéro</th><th scope="col" class="px-4 py-2 text-right font-medium">HT</th><th scope="col" class="px-4 py-2 font-medium">État</th></tr></thead>
              <tbody>
                @for (i of d.invoices; track i.id) {
                  <tr class="border-t border-slate-100">
                    <td class="px-4 py-2 capitalize">{{ month(i.month) }}</td>
                    <td class="px-4 py-2"><a class="text-orchid hover:underline" [routerLink]="['/admin/factures', i.id]">{{ i.number ?? 'brouillon' }}</a></td>
                    <td class="px-4 py-2 text-right tabular-nums">{{ money(i.totalHt) }}</td>
                    <td class="px-4 py-2 text-ink-soft">{{ invoiceLabels[i.status] }}{{ i.paidOn ? ' le ' + day(i.paidOn) : '' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          } @else {
            <p class="px-4 pt-2 pb-4 text-sm text-ink-soft">Aucune facture. Elle se génère dès que le CRA du mois est validé.</p>
          }
        </section>

        <!-- Journal -->
        <section class="card p-4" aria-labelledby="d-journal">
          <h2 id="d-journal" class="mb-2 font-semibold">Journal</h2>
          <ol class="space-y-1.5 text-sm">
            @for (e of d.journal; track $index) {
              <li class="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2"><time class="text-xs text-ink-soft tabular-nums" [attr.datetime]="e.at">{{ dateTime(e.at) }}</time><span>{{ e.text }}</span></li>
            }
          </ol>
        </section>
      </div>
    } @else {
      <div class="card flex items-center gap-2 p-8 text-sm text-ink-soft"><ng-icon name="lucideLoaderCircle" size="16" class="animate-spin" aria-hidden="true" /> Chargement…</div>
    }
  `,
})
export class MissionDossierPage implements OnInit {
  readonly id = input.required<string>();

  private readonly api = inject(Api);
  private readonly dialog = inject(Dialog);
  private readonly overlay = inject(Overlay);
  private readonly router = inject(Router);

  protected readonly dossier = signal<MissionDossier | null>(null);
  protected readonly loadError = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected readonly style = STEP_STYLE;
  protected readonly contractLabels = CONTRACT_STATUS_LABELS;
  protected readonly timesheetLabels = STATUS_LABELS;
  protected readonly invoiceLabels = INVOICE_STATUS_LABELS;
  protected readonly signatureText = signatureStatusText;
  protected readonly euros = formatEuros;
  protected readonly money = formatCents;
  protected readonly month = monthName;
  protected readonly day = (iso: string) => frDate(iso.slice(0, 10));
  protected readonly dateTime = (iso: string) => new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Paris' });

  protected readonly period = computed(() => {
    const m = this.dossier()!.mission;
    return m.endDate ? `du ${frDate(m.startDate)} au ${frDate(m.endDate)}` : `depuis le ${frDate(m.startDate)}`;
  });

  async ngOnInit(): Promise<void> {
    try {
      this.dossier.set(await this.api.missionDossier(this.id()));
    } catch (err) {
      this.loadError.set(apiError(err).error);
    }
  }

  private async reload(): Promise<void> {
    try {
      this.dossier.set(await this.api.missionDossier(this.id()));
    } catch (err) {
      this.error.set(apiError(err).error);
    }
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await action();
    } catch (err) {
      this.error.set(apiError(err).error);
    } finally {
      this.busy.set(false);
    }
  }

  /** Prochaine action : sur place (invitation, génération) ou page de l'action. */
  act(t: TodoItem): void {
    switch (t.kind) {
      case 'ACCES_A_ENVOYER':
      case 'INVITATION_NON_UTILISEE':
        void this.invite('maintenant');
        return;
      case 'CONTRAT_A_GENERER':
        this.generate();
        return;
      case 'FACTURE_A_GENERER':
        if (this.dossier()?.billableMonth) void this.generateInvoice(this.dossier()!.billableMonth!);
        return;
      default:
        void this.router.navigate([t.link.path], { queryParams: t.link.query });
    }
  }

  invite(when: 'maintenant' | 'signature'): Promise<void> {
    return this.run(async () => this.dossier.set(await this.api.inviteConsultant(this.id(), when)));
  }

  /** Brouillon de facture depuis le CRA validé (lignes calculées), puis la facture pour relecture et émission. */
  generateInvoice(month: string): Promise<void> {
    return this.run(async () => {
      const { id } = await this.api.createInvoice(this.id(), month);
      await this.router.navigate(['/admin/factures', id]);
    });
  }

  generate(): void {
    openGenerateContract(this.dialog, this.router, { missionId: this.id() });
  }

  /** Modification de la mission dans le panneau habituel, puis dossier relu. */
  editMission(): Promise<void> {
    return this.run(async () => {
      const [missions, users, clients, settings] = await Promise.all([this.api.missions(), this.api.users(), this.api.clients(), this.api.settings()]);
      const mission = missions.find((m) => m.id === this.id());
      if (!mission) throw new Error('Mission introuvable');
      const ref = this.dialog.open<boolean, MissionDrawerData>(MissionDrawer, {
        data: { mission, consultants: users.filter((u) => u.active), clients, settings },
        positionStrategy: this.overlay.position().global().right('0').top('0'),
        height: '100dvh',
        backdropClass: ['bg-ink/40'],
        ariaLabel: `Modifier la mission ${mission.label}`,
      });
      ref.closed.subscribe((changed) => {
        if (changed) void this.reload();
      });
    });
  }
}
