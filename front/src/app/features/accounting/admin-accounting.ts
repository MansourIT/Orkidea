import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { NgIcon } from '@ng-icons/core';
import { ACCOUNT_LABELS, DEFAULT_ACCOUNTING_SETTINGS, type AccountingPreview, type AccountingSettings } from '@shared/comptabilite';
import { addMonths, monthOf, todayInParis } from '@shared/dates';
import { formatCents } from '@shared/factures';
import { EXPENSE_CATEGORY_LABELS, type ExpenseCategory } from '@shared/frais';
import { Api, apiError } from '../../core/api';

type AccountKey = keyof typeof ACCOUNT_LABELS;
type JournalKey = keyof AccountingSettings['journals'];

const lastDay = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
};

/**
 * Export comptable : écritures de ventes, d'encaissements et de notes de frais d'une période, au format FEC
 * (18 colonnes, tabulations), pour l'import dans l'outil comptable (Pennylane, Tiime, Qonto, cabinet…).
 */
@Component({
  selector: 'app-admin-accounting',
  imports: [NgIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (error()) { <div class="alert-error mb-4" role="alert">{{ error() }}</div> }
    @if (info()) { <div class="alert-success mb-4" role="status">{{ info() }}</div> }

    <section class="card p-4 sm:p-6" aria-labelledby="cpt-periode">
      <h2 id="cpt-periode" class="text-base font-semibold">Période</h2>
      <div class="mt-3 flex flex-wrap items-end gap-3">
        @for (p of presets; track p.label) {
          <button type="button" class="btn-secondary py-1.5 text-sm" [class.ring-2]="from() === p.from && to() === p.to" [attr.aria-pressed]="from() === p.from && to() === p.to" (click)="period(p.from, p.to)">{{ p.label }}</button>
        }
        <div><label for="cpt-from" class="label text-xs">Du</label><input id="cpt-from" type="date" class="input py-1.5" [value]="from()" (change)="period($any($event.target).value, to())" /></div>
        <div><label for="cpt-to" class="label text-xs">Au</label><input id="cpt-to" type="date" class="input py-1.5" [value]="to()" (change)="period(from(), $any($event.target).value)" /></div>
      </div>
    </section>

    <section class="card mt-4 p-4 sm:p-6" aria-labelledby="cpt-ecritures">
      <div class="flex flex-wrap items-center gap-3">
        <h2 id="cpt-ecritures" class="flex-1 text-base font-semibold">Écritures</h2>
        @if (preview(); as p) {
          @if (p.lines) {
            <a class="btn-primary" [href]="api.accountingExportUrl(p.from, p.to)" [attr.download]="p.fileName"><ng-icon name="lucideDownload" size="16" aria-hidden="true" /> Télécharger {{ p.fileName }}</a>
          }
        }
      </div>
      <p class="mt-1 text-xs text-ink-soft">
        Factures et avoirs émis, règlements reçus (lettrés avec leur facture), notes de frais des CRA soumis. Fichier au format FEC (tabulations, UTF-8)
        à importer dans l’outil comptable ; ce n’est pas le FEC légal de la société, que produit son logiciel comptable.
      </p>
      @if (!preview()) {
        <p class="mt-4 flex items-center gap-2 text-sm text-ink-soft" role="status"><ng-icon name="lucideLoaderCircle" size="16" class="animate-spin" aria-hidden="true" /> Chargement…</p>
      } @else {
        @let p = preview()!;
        @if (!p.lines) {
          <p class="mt-4 text-sm text-ink-soft">Aucune écriture sur cette période.</p>
        } @else {
          <div class="mt-4 overflow-x-auto">
            <table class="w-full text-sm">
              <caption class="sr-only">Synthèse par journal</caption>
              <thead><tr class="border-b border-slate-200 text-left text-xs text-ink-soft"><th class="py-2 pr-3 font-medium">Journal</th><th class="py-2 pr-3 text-right font-medium">Écritures</th><th class="py-2 pr-3 text-right font-medium">Débit</th><th class="py-2 text-right font-medium">Crédit</th></tr></thead>
              <tbody>
                @for (j of p.journals; track j.code) {
                  <tr class="border-b border-slate-100">
                    <th scope="row" class="py-2 pr-3 text-left font-medium"><span class="mr-2 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs">{{ j.code }}</span> {{ j.label }}</th>
                    <td class="py-2 pr-3 text-right">{{ j.entries }}</td>
                    <td class="py-2 pr-3 text-right tabular-nums">{{ money(j.debit) }}</td>
                    <td class="py-2 text-right tabular-nums">{{ money(j.credit) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
        @if (p.warnings.length) {
          <div class="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="region" aria-label="Points à vérifier">
            <p class="flex items-center gap-2 font-semibold"><ng-icon name="lucideTriangleAlert" size="16" aria-hidden="true" /> À vérifier avant l’import</p>
            <ul class="mt-1 list-disc pl-6">@for (w of p.warnings; track w) { <li>{{ w }}</li> }</ul>
          </div>
        }
      }
    </section>

    @if (draft(); as d) {
      <section class="card mt-4 p-4 sm:p-6" aria-labelledby="cpt-plan">
        <h2 id="cpt-plan" class="text-base font-semibold">Plan comptable</h2>
        <p class="mt-1 text-xs text-ink-soft">Comptes du plan comptable général proposés par défaut : à faire valider par l’expert-comptable. Les clients et consultants ont un compte auxiliaire dérivé de leur nom (ex. CCLIENTALPHA, SJEANDUPONT).</p>
        <div class="mt-4 grid gap-3 sm:grid-cols-3">
          @for (j of journalKeys; track j.key) {
            <div><label [for]="'cpt-j-' + j.key" class="label text-xs">Journal – {{ j.label }}</label><input [id]="'cpt-j-' + j.key" class="input py-1.5 font-mono uppercase" [value]="d.journals[j.key]" (change)="journal(j.key, $any($event.target).value)" /></div>
          }
        </div>
        <div class="mt-3 grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
          @for (a of accountKeys; track a) {
            <div><label [for]="'cpt-a-' + a" class="label text-xs">{{ accountLabels[a] }}</label><input [id]="'cpt-a-' + a" class="input py-1.5 font-mono" inputmode="numeric" [value]="d.accounts[a]" (change)="account(a, $any($event.target).value)" /></div>
          }
          @for (c of categories; track c) {
            <div><label [for]="'cpt-c-' + c" class="label text-xs">Frais – {{ categoryLabels[c] }}</label><input [id]="'cpt-c-' + c" class="input py-1.5 font-mono" inputmode="numeric" [value]="d.accounts.expenses[c]" (change)="expenseAccount(c, $any($event.target).value)" /></div>
          }
        </div>
        <div class="mt-4 flex justify-end gap-2">
          <button type="button" class="btn-secondary" (click)="draft.set(defaults())">Valeurs par défaut</button>
          <button type="button" class="btn-primary" [disabled]="busy()" (click)="save()"><ng-icon name="lucideSave" size="16" aria-hidden="true" /> Enregistrer le plan comptable</button>
        </div>
      </section>
    }
  `,
})
export class AdminAccounting implements OnInit {
  protected readonly api = inject(Api);
  protected readonly money = formatCents;
  protected readonly accountLabels = ACCOUNT_LABELS;
  protected readonly accountKeys = Object.keys(ACCOUNT_LABELS) as AccountKey[];
  protected readonly categories = Object.keys(EXPENSE_CATEGORY_LABELS) as ExpenseCategory[];
  protected readonly categoryLabels = EXPENSE_CATEGORY_LABELS;
  protected readonly journalKeys: { key: JournalKey; label: string }[] = [
    { key: 'sales', label: 'ventes' },
    { key: 'bank', label: 'banque' },
    { key: 'expenses', label: 'notes de frais' },
  ];
  protected readonly presets = (() => {
    const month = monthOf(todayInParis());
    const prev = addMonths(month, -1);
    const year = Number(month.slice(0, 4));
    const q = Math.floor((Number(month.slice(5, 7)) - 1) / 3); // trimestre courant (0-3)
    const qStart = q === 0 ? `${year - 1}-10` : `${year}-${String((q - 1) * 3 + 1).padStart(2, '0')}`;
    return [
      { label: 'Mois précédent', from: `${prev}-01`, to: lastDay(prev) },
      { label: 'Trimestre précédent', from: `${qStart}-01`, to: lastDay(addMonths(qStart, 2)) },
      { label: `Année ${year}`, from: `${year}-01-01`, to: `${year}-12-31` },
      { label: `Année ${year - 1}`, from: `${year - 1}-01-01`, to: `${year - 1}-12-31` },
    ];
  })();

  protected readonly from = signal(this.presets[0].from);
  protected readonly to = signal(this.presets[0].to);
  protected readonly preview = signal<AccountingPreview | null>(null);
  protected readonly draft = signal<AccountingSettings | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly info = signal<string | null>(null);
  protected readonly defaults = () => structuredClone(DEFAULT_ACCOUNTING_SETTINGS);

  async ngOnInit(): Promise<void> {
    try {
      this.draft.set(await this.api.accountingSettings());
    } catch (err) {
      this.error.set(apiError(err).error);
    }
    await this.load();
  }

  protected async period(from: string, to: string): Promise<void> {
    if (!from || !to) return;
    this.from.set(from);
    this.to.set(to);
    await this.load();
  }

  private async load(): Promise<void> {
    this.preview.set(null);
    this.error.set(null);
    try {
      this.preview.set(await this.api.accountingPreview(this.from(), this.to()));
    } catch (err) {
      this.error.set(apiError(err).error);
    }
  }

  protected journal(key: JournalKey, value: string): void {
    this.draft.update((d) => d && { ...d, journals: { ...d.journals, [key]: value.trim().toUpperCase() } });
  }
  protected account(key: AccountKey, value: string): void {
    this.draft.update((d) => d && { ...d, accounts: { ...d.accounts, [key]: value.trim() } });
  }
  protected expenseAccount(c: ExpenseCategory, value: string): void {
    this.draft.update((d) => d && { ...d, accounts: { ...d.accounts, expenses: { ...d.accounts.expenses, [c]: value.trim() } } });
  }

  async save(): Promise<void> {
    const d = this.draft();
    if (!d) return;
    this.busy.set(true);
    this.error.set(null);
    this.info.set(null);
    try {
      this.draft.set(await this.api.saveAccountingSettings(d));
      this.info.set('Plan comptable enregistré.');
      await this.load();
    } catch (err) {
      const e = apiError(err);
      this.error.set(e.details?.length ? `${e.error} : ${e.details.join(' ; ')}` : e.error);
    } finally {
      this.busy.set(false);
    }
  }
}
