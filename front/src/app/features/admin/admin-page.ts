import { ChangeDetectionStrategy, Component, computed, inject, input, viewChild } from '@angular/core';
import type { HasUnsavedChanges } from '../../core/unsaved-changes.guard';
import { Confirm } from '../../ui/confirm-dialog';
import { type AdminSection, isAdminSection, sectionLabel } from './admin-layout';
import { AdminClients } from './admin-clients';
import { AdminContracts } from './admin-contracts';
import { AdminInvoices } from '../invoices/admin-invoices';
import { AdminTodo } from '../mission-dossier/admin-todo';
import { AdminMissions } from './admin-missions';
import { AdminSettings } from './admin-settings';
import { AdminTimesheets } from './admin-timesheets';
import { AdminUsers } from './admin-users';

/** Back-office Orkidea : la section affichée est dans l'URL (?onglet=…), le menu est dans AdminLayout. */
@Component({
  selector: 'app-admin-page',
  imports: [AdminTodo, AdminTimesheets, AdminUsers, AdminClients, AdminMissions, AdminContracts, AdminInvoices, AdminSettings],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1 class="text-2xl font-bold sm:text-3xl">{{ title() }}</h1>
    <div class="mt-5">
      @switch (tab()) {
        @case ('a-faire') { <app-admin-todo /> }
        @case ('cra') { <app-admin-timesheets /> }
        @case ('consultants') { <app-admin-users /> }
        @case ('clients') { <app-admin-clients /> }
        @case ('missions') { <app-admin-missions /> }
        @case ('contrats') { <app-admin-contracts /> }
        @case ('factures') { <app-admin-invoices /> }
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
