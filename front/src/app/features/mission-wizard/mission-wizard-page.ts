import { ChangeDetectionStrategy, Component, ElementRef, OnInit, effect, inject, input, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon } from '@ng-icons/core';
import { ClientStep } from './steps/client-step';
import { ConsultantStep } from './steps/consultant-step';
import { MissionStep } from './steps/mission-step';
import { AccessStep } from './steps/access-step';
import { ContractStep } from './steps/contract-step';
import { RecapStep } from './steps/recap-step';
import { SignatureStep } from './steps/signature-step';
import { clientName, consultantName } from './wizard.model';
import { WizardStore } from './wizard.store';

/**
 * Assistant « Nouvelle mission » : une question par écran, Entrée pour continuer, brouillon enregistré à chaque étape.
 * Après la création, trois étapes facultatives : contrat (génération, informations manquantes, émission), envoi au client, accès du consultant.
 * Route /admin/nouvelle-mission (?brouillon=<id> pour reprendre).
 */
@Component({
  selector: 'app-mission-wizard-page',
  imports: [NgIcon, RouterLink, ClientStep, ConsultantStep, MissionStep, RecapStep, ContractStep, SignatureStep, AccessStep],
  providers: [WizardStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="mx-auto max-w-5xl">
      <div class="mb-4 flex flex-wrap items-center justify-between gap-2">
        <a routerLink="/admin" [queryParams]="{ onglet: 'missions' }" class="btn-ghost -ml-2 px-2 text-sm"><ng-icon name="lucideChevronLeft" size="16" aria-hidden="true" /> Missions</a>
        @if (store.created()) {
          @if (!store.outcome()) { <p class="text-xs font-medium text-emerald-700" role="status">Mission créée · étapes suivantes facultatives</p> }
        } @else {
          <p class="text-xs text-ink-soft" aria-live="polite">
            @switch (store.draft()) {
              @case ('enregistrement') { Enregistrement du brouillon… }
              @case ('enregistre') { Brouillon enregistré }
              @case ('erreur') { <span class="text-red-700">Brouillon non enregistré</span> }
            }
          </p>
        }
      </div>

      @if (store.loading()) {
        <div class="card flex items-center gap-2 p-10 text-sm text-ink-soft"><ng-icon name="lucideLoaderCircle" size="16" class="animate-spin" aria-hidden="true" /> Chargement…</div>
      } @else if (store.outcome(); as o) {
        <section class="card p-8 sm:p-10" aria-labelledby="wz-done">
          <span class="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-700"><ng-icon name="lucideCircleCheck" size="26" aria-hidden="true" /></span>
          <h1 id="wz-done" class="mt-4 text-2xl font-bold" tabindex="-1" #doneTitle>La mission est lancée</h1>
          <p class="mt-1 max-w-prose text-ink-soft">{{ store.data().mission.label }} · {{ summary() }}</p>

          <ul class="mt-6 space-y-2 text-sm" aria-label="Récapitulatif">
            <li class="flex items-start gap-2"><ng-icon name="lucideCircleCheck" size="18" class="shrink-0 text-emerald-700" aria-hidden="true" /> Mission créée{{ store.data().clientMode === 'nouveau' ? ', avec le nouveau client' : '' }}{{ store.data().consultantMode === 'nouveau' ? ' et le compte du consultant' : '' }}.</li>
            <li class="flex items-start gap-2">
              @switch (o.contract) {
                @case ('emis') { <ng-icon name="lucideCircleCheck" size="18" class="shrink-0 text-emerald-700" aria-hidden="true" /> Contrat {{ store.contract()?.number }} émis. }
                @case ('brouillon') { <ng-icon name="lucideCircleAlert" size="18" class="shrink-0 text-amber-800" aria-hidden="true" /> Contrat en brouillon : à relire et émettre depuis sa fiche. }
                @default { <ng-icon name="lucideCircleAlert" size="18" class="shrink-0 text-amber-800" aria-hidden="true" /> Contrat à générer depuis l’onglet Contrats. }
              }
            </li>
            @if (o.contract === 'emis') {
              <li class="flex items-start gap-2">
                @switch (o.signature) {
                  @case ('envoye') { <ng-icon name="lucideCircleCheck" size="18" class="shrink-0 text-emerald-700" aria-hidden="true" /> Envoyé pour signature à {{ store.contract()?.signature?.signerEmail }}. Déposez la version signée à réception. }
                  @case ('autre') { <ng-icon name="lucideCircleCheck" size="18" class="shrink-0 text-emerald-700" aria-hidden="true" /> Contrat marqué envoyé. Déposez la version signée à réception. }
                  @default { <ng-icon name="lucideCircleAlert" size="18" class="shrink-0 text-amber-800" aria-hidden="true" /> Contrat à envoyer au client depuis sa fiche. }
                }
              </li>
            }
            <li class="flex items-start gap-2">
              @switch (o.access) {
                @case ('invite') { <ng-icon name="lucideCircleCheck" size="18" class="shrink-0 text-emerald-700" aria-hidden="true" /> Invitation envoyée au consultant. }
                @case ('programme') { <ng-icon name="lucideHourglass" size="18" class="shrink-0 text-orchid" aria-hidden="true" /> Invitation du consultant programmée : elle partira au dépôt du contrat signé. }
                @case ('deja') { <ng-icon name="lucideCircleCheck" size="18" class="shrink-0 text-emerald-700" aria-hidden="true" /> Le consultant a déjà accès à son CRA. }
                @default { <ng-icon name="lucideCircleAlert" size="18" class="shrink-0 text-amber-800" aria-hidden="true" /> Accès du consultant à envoyer depuis le dossier de la mission. }
              }
            </li>
          </ul>

          <div class="mt-6 flex flex-wrap gap-2">
            <a class="btn-primary" [routerLink]="['/admin/missions', store.created()!.missionId]"><ng-icon name="lucideListChecks" size="16" aria-hidden="true" /> Ouvrir le dossier de mission</a>
            @if (store.contract(); as c) {
              <a class="btn-secondary" [routerLink]="['/admin/contrats', c.id]"><ng-icon name="lucideFileText" size="16" aria-hidden="true" /> Ouvrir le contrat</a>
            }
            <button type="button" class="btn-ghost" (click)="store.restart()"><ng-icon name="lucidePlus" size="16" aria-hidden="true" /> Créer une autre mission</button>
          </div>
        </section>
      } @else {
        <div class="card grid overflow-hidden lg:grid-cols-[15rem_minmax(0,1fr)]">
          <nav class="border-b border-slate-200 bg-canvas px-3 py-3 lg:border-r lg:border-b-0 lg:py-6" aria-label="Étapes de la nouvelle mission">
            <ol class="flex gap-1 overflow-x-auto lg:flex-col">
              @for (s of store.steps; track s.id; let i = $index) {
                <li class="shrink-0">
                  <button type="button" class="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm disabled:cursor-not-allowed disabled:opacity-50"
                    [class]="i === store.step() ? 'bg-orchid-50 font-semibold text-orchid-700' : 'text-ink hover:bg-slate-100'"
                    [attr.aria-current]="i === store.step() ? 'step' : null" [disabled]="i > store.reachable() || i < store.minStep()" (click)="store.goTo(i)">
                    <span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-bold"
                      [class]="i < store.step() ? 'border-orchid bg-orchid text-white' : i === store.step() ? 'border-orchid text-orchid' : 'border-slate-300 text-ink-soft'">
                      @if (i < store.step()) { ✓ } @else { {{ i + 1 }} }
                    </span>
                    <span [class.hidden]="i !== store.step()" class="lg:inline">{{ s.label }}</span>
                  </button>
                </li>
              }
            </ol>
          </nav>

          <form class="flex min-w-0 flex-col" (submit)="$event.preventDefault(); store.next()" novalidate [attr.aria-labelledby]="'wz-q'">
            <div class="h-1 bg-slate-100" role="progressbar" aria-label="Avancement" [attr.aria-valuenow]="store.step() + 1" aria-valuemin="1" [attr.aria-valuemax]="store.steps.length">
              <div class="h-full bg-orchid transition-[width] duration-300" [style.width.%]="(store.step() / (store.steps.length - 1)) * 100"></div>
            </div>
            <div class="flex-1 px-5 py-6 sm:px-10 sm:py-8">
              <p class="font-mono text-xs text-orchid">{{ store.step() + 1 }} / {{ store.steps.length }} →</p>
              <h1 id="wz-q" class="mt-1 text-2xl font-bold text-balance focus:outline-none sm:text-3xl" tabindex="-1" #question>{{ store.current().question }}</h1>
              @if (store.current().hint; as h) { <p class="mt-1 text-ink-soft">{{ h }}</p> }
              <div class="mt-6">
                @switch (store.current().id) {
                  @case ('client') { <app-wizard-client-step /> }
                  @case ('consultant') { <app-wizard-consultant-step /> }
                  @case ('mission') { <app-wizard-mission-step /> }
                  @case ('recap') { <app-wizard-recap-step /> }
                  @case ('contrat') { <app-wizard-contract-step /> }
                  @case ('signature') { <app-wizard-signature-step /> }
                  @case ('acces') { <app-wizard-access-step /> }
                }
              </div>
            </div>
            <footer class="flex flex-wrap items-center gap-2 border-t border-slate-200 px-5 py-3 sm:px-10">
              @if (store.error(); as e) {
                <p class="flex w-full items-start gap-2 text-sm text-red-700" role="alert"><ng-icon name="lucideCircleAlert" size="16" class="mt-0.5 shrink-0" aria-hidden="true" />{{ e }}</p>
              }
              <button type="button" class="btn-ghost" [class.invisible]="!store.canGoBack()" (click)="store.back()"><ng-icon name="lucideChevronLeft" size="16" aria-hidden="true" /> Retour</button>
              <span class="ml-auto hidden text-xs text-ink-soft sm:inline">Appuyez sur <kbd class="rounded border border-b-2 border-slate-300 px-1 font-mono">Entrée</kbd></span>
              @if (store.current().optional) {
                <button type="button" class="btn-ghost" (click)="store.skip()" [disabled]="store.busy()">Passer cette étape</button>
              }
              <button type="submit" class="btn-primary" [disabled]="store.busy()">
                @if (store.busy()) { <ng-icon name="lucideLoaderCircle" size="16" class="animate-spin" aria-hidden="true" /> }
                {{ store.primaryLabel() }}
                @if (store.current().phase === 'creation' && store.current().id !== 'recap') { <ng-icon name="lucideChevronRight" size="16" aria-hidden="true" /> }
              </button>
            </footer>
          </form>
        </div>
      }
    </div>
  `,
})
export class MissionWizardPage implements OnInit {
  /** ?brouillon=<id> : reprise d'un brouillon. */
  readonly brouillon = input<string>();

  protected readonly store = inject(WizardStore);
  private readonly question = viewChild<ElementRef<HTMLElement>>('question');
  private readonly doneTitle = viewChild<ElementRef<HTMLElement>>('doneTitle');

  constructor() {
    // À chaque étape, le focus revient sur la question (lecteurs d'écran, saisie au clavier).
    let first = true;
    effect(() => {
      this.store.step();
      const el = this.question()?.nativeElement;
      if (first) {
        first = false;
        return;
      }
      el?.focus();
    });
    effect(() => this.doneTitle()?.nativeElement.focus());
  }

  ngOnInit(): void {
    void this.store.init(this.brouillon() ?? null);
  }

  protected summary(): string {
    const d = this.store.data();
    const ctx = this.store.ctx();
    return [clientName(d, ctx), consultantName(d, ctx)].filter(Boolean).join(' · ');
  }
}
