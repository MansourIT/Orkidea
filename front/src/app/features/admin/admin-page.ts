import { ChangeDetectionStrategy, Component, computed, inject, input, viewChild } from '@angular/core';
import type { HasUnsavedChanges } from '../../core/unsaved-changes.guard';
import { Confirm } from '../../ui/confirm-dialog';
import { type AdminSection, isAdminSection, sectionLabel } from './admin-layout';
import { AdminClients } from './admin-clients';
import { AdminContracts } from './admin-contracts';
import { AdminInvoices } from '../invoices/admin-invoices';
import { AdminMissions } from './admin-missions';
import { AdminSettings } from './admin-settings';
import { AdminTimesheets } from './admin-timesheets';
import { AdminUsers } from './admin-users';
import { AdminProjects } from '../projects/admin-projects';
import { ProjectRoadmap } from '../projects/project-roadmap';
import { ProjectCapacity } from '../projects/project-capacity';
import { ProjectArbitrage } from '../projects/project-arbitrage';
import { ProjectCommittee } from '../projects/project-committee';
import { AdminReminders } from '../reminders/admin-reminders';
import { AdminAccounting } from '../accounting/admin-accounting';

/** Back-office Orkidea : la section affichée est dans l'URL (?onglet=…), le menu est dans AdminLayout. */
@Component({
  selector: 'app-admin-page',
  imports: [AdminTimesheets, AdminProjects, ProjectRoadmap, ProjectCapacity, ProjectArbitrage, ProjectCommittee, AdminReminders, AdminUsers, AdminClients, AdminMissions, AdminContracts, AdminInvoices, AdminAccounting, AdminSettings],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1 class="text-2xl font-bold sm:text-3xl print:text-xl">{{ title() }}</h1>
    <div class="mt-5">
      @switch (tab()) {
        @case ('cra') { <app-admin-timesheets /> }
        @case ('relances') { <app-admin-reminders /> }
        @case ('projets') { <app-admin-projects /> }
        @case ('feuille-de-route') { <app-project-roadmap /> }
        @case ('plan-de-charge') { <app-project-capacity /> }
        @case ('arbitrage') { <app-project-arbitrage /> }
        @case ('comite') { <app-project-committee /> }
        @case ('consultants') { <app-admin-users /> }
        @case ('clients') { <app-admin-clients /> }
        @case ('missions') { <app-admin-missions /> }
        @case ('contrats') { <app-admin-contracts /> }
        @case ('factures') { <app-admin-invoices /> }
        @case ('comptabilite') { <app-admin-accounting /> }
        @case ('parametres') { <app-admin-settings /> }
      }
    </div>
  `,
})
export class AdminPage implements HasUnsavedChanges {
  private readonly confirm = inject(Confirm);
  private readonly settings = viewChild(AdminSettings);
  readonly onglet = input<string>();
  protected readonly tab = computed<AdminSection>(() => {
    const o = this.onglet();
    return isAdminSection(o) ? o : 'cra';
  });
  protected readonly title = computed(() => sectionLabel(this.tab()));

  /** Paramètres modifiés mais non enregistrés : confirmation avant de changer d'onglet ou de page. */
  async confirmLeave(): Promise<boolean> {
    if (!this.settings()?.hasUnsavedChanges()) return true;
    return this.confirm.ask({
      title: 'Paramètres non enregistrés',
      message: 'Vos modifications des paramètres seront perdues.',
      confirmLabel: 'Quitter sans enregistrer',
      cancelLabel: 'Rester',
      tone: 'danger',
    });
  }
}
