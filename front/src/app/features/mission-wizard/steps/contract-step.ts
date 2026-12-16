import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon } from '@ng-icons/core';
import { parseMarkdown, parseTemplate, renderTemplate } from '@shared/contrats';
import { ContractPreview } from '../../contracts/contract-preview';
import { MissingFieldsForm } from '../../contracts/missing-fields-form';
import { WizardStore } from '../wizard.store';

/** Étape 5 : modèle, aperçu du contrat généré, informations manquantes complétées sur place. */
@Component({
  selector: 'app-wizard-contract-step',
  imports: [NgIcon, RouterLink, ContractPreview, MissingFieldsForm],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (store.templates().length) {
      <div class="flex flex-col gap-2" role="radiogroup" aria-label="Modèles de contrat">
        @for (t of store.templates(); track t.id) {
          <button type="button" role="radio" class="choice" [attr.aria-checked]="store.templateId() === t.id" (click)="store.templateId.set(t.id)">
            <ng-icon name="lucideFileText" size="18" class="shrink-0 text-ink-soft" aria-hidden="true" />
            <span class="min-w-0 flex-1">
              <span class="block font-medium text-ink">{{ t.name }}</span>
              <span class="block truncate text-xs text-ink-soft">Version {{ t.published!.version }}{{ t.description ? ' · ' + t.description : '' }}</span>
            </span>
            @if (store.templateId() === t.id) { <ng-icon name="lucideCircleCheck" size="18" class="text-orchid" aria-hidden="true" /> }
          </button>
        }
      </div>
    } @else {
      <p class="alert-warning text-sm">
        Aucun modèle de contrat publié. Passez cette étape, puis créez un modèle dans
        <a class="font-medium text-orchid underline" routerLink="/admin" [queryParams]="{ onglet: 'contrats' }" target="_blank">Contrats › Modèles ↗</a>.
      </p>
    }

    @if (contract(); as c) {
      <div class="mt-5 space-y-4">
        @if (c.missing.length) {
          <app-missing-fields-form [missing]="c.missing" [ids]="ids()" (saved)="store.reloadContract()" />
        } @else {
          <p class="alert-success flex items-center gap-2 text-sm"><ng-icon name="lucideCircleCheck" size="16" aria-hidden="true" /> Prêt à émettre : toutes les informations sont renseignées.</p>
        }
        <div class="flex items-center justify-between gap-2">
          <h2 class="text-sm font-semibold text-ink">Aperçu du contrat</h2>
          <a class="text-xs font-medium text-orchid hover:underline" [routerLink]="['/admin/contrats', c.id]" target="_blank">Ajuster le texte ↗</a>
        </div>
        <div class="max-h-[26rem] overflow-y-auto rounded-xl border border-slate-200 bg-white p-5">
          <app-contract-preview [blocks]="blocks()" label="Aperçu du contrat généré" />
        </div>
      </div>
    }
  `,
})
export class ContractStep {
  protected readonly store = inject(WizardStore);
  /** Brouillon affiché seulement s'il correspond au modèle sélectionné. */
  protected readonly contract = computed(() => {
    const c = this.store.contract();
    return c && c.template.id === this.store.templateId() ? c : null;
  });
  protected readonly ids = computed(() => this.store.created()!);
  protected readonly blocks = computed(() => {
    const c = this.contract();
    return c ? parseMarkdown(renderTemplate(parseTemplate(c.body), c.data).text) : [];
  });
}
