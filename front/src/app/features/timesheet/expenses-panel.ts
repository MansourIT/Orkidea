import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { NgIcon } from '@ng-icons/core';
import { frDate } from '@shared/dates';
import { formatCents } from '@shared/factures';
import { EXPENSE_CATEGORY_LABELS, RECEIPT_MAX_BYTES, RECEIPT_TYPES, checkExpense, expenseTotals, needsReceipt, type Expense, type ExpenseCategory, type ExpenseInput } from '@shared/frais';
import { Api, apiError } from '../../core/api';
import { Confirm } from '../../ui/confirm-dialog';
import { TimesheetStore } from './timesheet.store';

const toCents = (v: string) => Math.round(Number(v.replace(',', '.').replace(/\s/g, '')) * 100);

/**
 * Notes de frais du mois : saisie (date, catégorie, montant TTC, TVA, mission, refacturation), justificatif photo ou PDF,
 * totaux. Modifiables tant que le CRA n'est pas soumis.
 */
@Component({
  selector: 'app-expenses-panel',
  imports: [NgIcon, ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card p-4 sm:p-6" aria-labelledby="frais-titre">
      <div class="flex flex-wrap items-center gap-3">
        <h2 id="frais-titre" class="flex-1 text-lg font-semibold">Notes de frais</h2>
        @if (list(); as l) {
          @if (l.editable && !editing()) {
            <button type="button" class="btn-secondary py-1.5" (click)="startNew()"><ng-icon name="lucidePlus" size="16" aria-hidden="true" /> Ajouter une dépense</button>
          }
        }
      </div>
      <p class="mt-1 text-xs text-ink-soft">Jointes au CRA du mois, avec le justificatif (photo du ticket ou PDF). Les dépenses refacturables sont ajoutées à la facture du client.</p>

      @if (error()) { <div class="alert-error mt-3" role="alert">{{ error() }}</div> }

      @if (editing()) {
        <form [formGroup]="form" (ngSubmit)="save()" class="mt-4 grid gap-3 rounded-xl border border-orchid-200 bg-orchid-50/40 p-4 sm:grid-cols-2 lg:grid-cols-4" [attr.aria-label]="editing() === 'new' ? 'Nouvelle dépense' : 'Modifier la dépense'" novalidate>
          <div><label for="fr-date" class="label">Date</label><input id="fr-date" type="date" class="input" formControlName="date" [min]="month() + '-01'" [max]="month() + '-31'" /></div>
          <div>
            <label for="fr-cat" class="label">Catégorie</label>
            <select id="fr-cat" class="input" formControlName="category">@for (c of categories; track c) { <option [value]="c">{{ categoryLabels[c] }}</option> }</select>
          </div>
          <div class="sm:col-span-2"><label for="fr-desc" class="label">Description</label><input id="fr-desc" class="input" formControlName="description" placeholder="Ex. : train Paris–Lyon, atelier client" /></div>
          <div><label for="fr-ttc" class="label">Montant TTC (€)</label><input id="fr-ttc" class="input text-right" inputmode="decimal" formControlName="ttc" /></div>
          <div><label for="fr-vat" class="label">dont TVA (€)</label><input id="fr-vat" class="input text-right" inputmode="decimal" formControlName="vat" placeholder="0" /></div>
          <div>
            <label for="fr-mission" class="label">Mission</label>
            <select id="fr-mission" class="input" formControlName="missionId"><option value="">Aucune</option>@for (m of missions(); track m.id) { <option [value]="m.id">{{ m.label }}</option> }</select>
          </div>
          <label class="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" class="h-4 w-4 accent-orchid" formControlName="rebillable" /> Refacturer au client</label>
          <div class="flex justify-end gap-2 sm:col-span-2 lg:col-span-4">
            <button type="button" class="btn-secondary" (click)="editing.set(null)">Annuler</button>
            <button type="submit" class="btn-primary" [disabled]="busy()">Enregistrer</button>
          </div>
        </form>
      }

      @if (!list()) {
        <p class="mt-4 flex items-center gap-2 text-sm text-ink-soft" role="status"><ng-icon name="lucideLoaderCircle" size="16" class="animate-spin" aria-hidden="true" /> Chargement…</p>
      } @else {
        @let l = list()!;
        <ul class="mt-4 divide-y divide-slate-100">
          @for (e of l.expenses; track e.id) {
            <li class="flex flex-wrap items-center gap-3 py-2.5 text-sm">
              <span class="w-20 shrink-0 text-ink-soft">{{ date(e.date) }}</span>
              <span class="min-w-48 flex-1">
                <span class="font-medium">{{ e.description }}</span>
                <span class="block text-xs text-ink-soft">{{ categoryLabels[e.category] }}{{ e.mission ? ' · ' + e.mission : '' }}{{ e.rebillable ? ' · refacturée' : '' }}</span>
              </span>
              <span class="text-right"><span class="font-semibold">{{ money(e.amountTtc) }}</span>@if (e.vat) { <span class="block text-xs text-ink-soft">dont TVA {{ money(e.vat) }}</span> }</span>
              <span class="flex items-center gap-1">
                @if (e.receipt) {
                  <a class="btn-ghost px-2 py-1 text-xs" [href]="api.receiptUrl(month(), e.id)" target="_blank" rel="noopener" [title]="e.receipt.name"><ng-icon name="lucidePaperclip" size="14" aria-hidden="true" /> Justificatif</a>
                } @else if (missing(e)) {
                  <span class="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-900">Justificatif manquant</span>
                }
                @if (l.editable) {
                  <label class="btn-ghost cursor-pointer px-2 py-1 text-xs" [attr.for]="'justif-' + e.id">
                    <ng-icon name="lucideCamera" size="14" aria-hidden="true" /> {{ e.receipt ? 'Remplacer' : 'Joindre' }}
                  </label>
                  <input class="sr-only" type="file" [id]="'justif-' + e.id" [accept]="accept" (change)="upload(e, $any($event.target))" />
                  <button type="button" class="btn-ghost p-1.5" [attr.aria-label]="'Modifier ' + e.description" (click)="startEdit(e)"><ng-icon name="lucidePencil" size="14" /></button>
                  <button type="button" class="btn-ghost p-1.5 text-red-700" [attr.aria-label]="'Supprimer ' + e.description" (click)="remove(e)"><ng-icon name="lucideTrash2" size="14" /></button>
                }
              </span>
            </li>
          } @empty {
            <li class="py-4 text-sm text-ink-soft">Aucune dépense ce mois-ci.</li>
          }
        </ul>
        @if (l.expenses.length) {
          @let t = totals();
          <p class="mt-2 flex flex-wrap justify-end gap-x-5 border-t border-slate-100 pt-3 text-sm">
            <span>Total TTC <b>{{ money(t.ttc) }}</b></span>
            <span class="text-ink-soft">TVA {{ money(t.vat) }}</span>
            @if (t.rebillableHt) { <span class="text-orchid-700">Refacturé HT {{ money(t.rebillableHt) }}</span> }
            @if (t.missingReceipts) { <span class="font-semibold text-amber-900">{{ t.missingReceipts }} justificatif{{ t.missingReceipts > 1 ? 's' : '' }} manquant{{ t.missingReceipts > 1 ? 's' : '' }}</span> }
          </p>
        }
        @if (!l.editable) { <p class="mt-2 text-xs text-ink-soft">CRA soumis : les notes de frais ne sont plus modifiables.</p> }
      }
    </section>
  `,
})
export class ExpensesPanel {
  readonly month = input.required<string>();
  protected readonly api = inject(Api);
  private readonly store = inject(TimesheetStore);
  private readonly confirm = inject(Confirm);
  protected readonly categories = Object.keys(EXPENSE_CATEGORY_LABELS) as ExpenseCategory[];
  protected readonly categoryLabels = EXPENSE_CATEGORY_LABELS;
  protected readonly accept = RECEIPT_TYPES.join(',');
  protected readonly money = formatCents;
  protected readonly date = (d: string) => frDate(d).slice(0, 5);
  protected readonly missing = needsReceipt;

  protected readonly list = signal<{ editable: boolean; expenses: Expense[] } | null>(null);
  protected readonly editing = signal<'new' | string | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly totals = computed(() => expenseTotals(this.list()?.expenses ?? []));
  /** Missions du consultant pour ce mois (activités de travail). */
  protected readonly missions = computed(() => {
    const seen = new Map<string, string>();
    for (const a of this.store.workActivities()) if (a.missionId && !seen.has(a.missionId)) seen.set(a.missionId, a.missionLabel ?? a.label);
    return [...seen].map(([id, label]) => ({ id, label }));
  });

  protected readonly form = inject(NonNullableFormBuilder).group({
    date: ['', Validators.required],
    category: ['TRANSPORT' as ExpenseCategory],
    description: ['', [Validators.required, Validators.maxLength(200)]],
    ttc: ['', Validators.required],
    vat: [''],
    missionId: [''],
    rebillable: [false],
  });

  constructor() {
    // Recharge au changement de mois et quand le statut du CRA change (soumission : figées).
    effect(() => {
      this.month();
      this.store.status();
      untracked(() => void this.load());
    });
  }

  private async load(): Promise<void> {
    try {
      const l = await this.api.expenses(this.month());
      this.list.set({ editable: l.editable, expenses: l.expenses });
    } catch (err) {
      this.error.set(apiError(err).error);
    }
  }

  protected startNew(): void {
    const today = new Date().toISOString().slice(0, 10);
    this.form.reset({ date: today.startsWith(this.month()) ? today : `${this.month()}-01`, category: 'TRANSPORT', description: '', ttc: '', vat: '', missionId: this.missions()[0]?.id ?? '', rebillable: false });
    this.error.set(null);
    this.editing.set('new');
  }

  protected startEdit(e: Expense): void {
    this.form.reset({ date: e.date, category: e.category, description: e.description, ttc: String(e.amountTtc / 100).replace('.', ','), vat: e.vat ? String(e.vat / 100).replace('.', ',') : '', missionId: e.missionId ?? '', rebillable: e.rebillable });
    this.error.set(null);
    this.editing.set(e.id);
  }

  async save(): Promise<void> {
    const v = this.form.getRawValue();
    const body: ExpenseInput = {
      date: v.date, category: v.category, description: v.description.trim(), amountTtc: toCents(v.ttc), vat: v.vat.trim() ? toCents(v.vat) : 0,
      missionId: v.missionId || null, rebillable: v.rebillable,
    };
    const errors = checkExpense({ ...body, amountTtc: Number.isFinite(body.amountTtc) ? body.amountTtc : 0 }, this.month());
    if (errors.length) {
      this.error.set(errors.join(' · '));
      return;
    }
    const id = this.editing();
    await this.run(async () => {
      if (id === 'new') await this.api.createExpense(this.month(), body);
      else if (id) await this.api.updateExpense(this.month(), id, body);
      this.editing.set(null);
    });
  }

  protected async upload(e: Expense, input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!(RECEIPT_TYPES as readonly string[]).includes(file.type)) {
      this.error.set('Justificatif : photo (JPEG, PNG, WebP) ou PDF.');
      return;
    }
    if (file.size > RECEIPT_MAX_BYTES) {
      this.error.set('Justificatif trop lourd (5 Mo au plus).');
      return;
    }
    await this.run(() => this.api.uploadReceipt(this.month(), e.id, file));
  }

  protected async remove(e: Expense): Promise<void> {
    const ok = await this.confirm.ask({ title: 'Supprimer la dépense ?', message: `« ${e.description} » et son justificatif seront supprimés.`, confirmLabel: 'Supprimer', tone: 'danger' });
    if (ok) await this.run(() => this.api.deleteExpense(this.month(), e.id));
  }

  private async run(fn: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await fn();
      await this.load();
    } catch (err) {
      const e = apiError(err);
      this.error.set(e.details?.length ? `${e.error} : ${e.details.join(' ; ')}` : e.error);
    } finally {
      this.busy.set(false);
    }
  }
}
