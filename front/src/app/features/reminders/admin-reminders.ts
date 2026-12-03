import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { NgIcon } from '@ng-icons/core';
import { frDate, parisDateTime } from '@shared/dates';
import { REMINDER_KIND_LABELS, type ReminderKind, type ReminderPreview, type ReminderSettings, type SentReminder } from '@shared/relances';
import { Api, apiError } from '../../core/api';
import { Confirm } from '../../ui/confirm-dialog';
import { ToggleSwitch } from '../../ui/toggle-switch';

const KIND_CLASSES: Record<ReminderKind, string> = {
  FIN_DE_MOIS: 'bg-sky-50 text-sky-800',
  CRA_EN_RETARD: 'bg-amber-50 text-amber-900',
  CRA_REJETE: 'bg-red-50 text-red-800',
  VALIDATION: 'bg-orchid-50 text-orchid-700',
  FACTURE_IMPAYEE: 'bg-slate-100 text-slate-800',
};

type NumberPath = ['consultants', 'everyDays' | 'max'] | ['validators', 'afterDays' | 'everyDays' | 'max'] | ['invoices', 'afterDueDays' | 'everyDays' | 'max'];

/**
 * Relances automatiques : activation et réglages, aperçu de ce qui part au prochain passage (jours ouvrés vers 9 h),
 * envoi immédiat et journal des envois. Aucun envoi tant que l'interrupteur général est coupé.
 */
@Component({
  selector: 'app-admin-reminders',
  imports: [NgIcon, ToggleSwitch],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (error()) { <div class="alert-error mb-4" role="alert">{{ error() }}</div> }
    @if (info()) { <div class="alert-success mb-4" role="status">{{ info() }}</div> }

    @if (!draft()) {
      <p class="card flex items-center gap-2 p-8 text-sm text-ink-soft" role="status"><ng-icon name="lucideLoaderCircle" size="16" class="animate-spin" aria-hidden="true" /> Chargement…</p>
    } @else {
      @let d = draft()!;
      <section class="card flex flex-wrap items-center gap-4 p-4" aria-label="Activation">
        <div class="min-w-64 flex-1">
          <p class="font-semibold">{{ d.enabled ? 'Relances automatiques activées' : 'Relances automatiques désactivées' }}</p>
          <p class="text-sm text-ink-soft">Envoi les jours ouvrés vers 9 h. Chaque relance ne part qu’une fois, même si l’envoi est relancé à la main.</p>
        </div>
        <app-switch label="Activer les relances automatiques" [checked]="d.enabled" (checkedChange)="set(['enabled'], $event)" />
      </section>

      <div class="mt-4 grid gap-4 lg:grid-cols-3">
        <section class="card p-4" aria-labelledby="rel-consultants">
          <h2 id="rel-consultants" class="mb-3 text-base font-semibold">Consultants</h2>
          @for (c of consultantChecks; track c.key) {
            <label class="mb-2 flex items-start gap-2 text-sm"><input type="checkbox" class="mt-0.5 h-4 w-4 accent-orchid" [checked]="d.consultants[c.key]" (change)="set(['consultants', c.key], $any($event.target).checked)" /><span>{{ c.label }}<span class="block text-xs text-ink-soft">{{ c.hint }}</span></span></label>
          }
          <div class="mt-3 grid grid-cols-2 gap-3">
            <div><label for="rc-every" class="label text-xs">Puis tous les (jours ouvrés)</label><input id="rc-every" type="number" min="1" max="10" class="input py-1.5" [value]="d.consultants.everyDays" (change)="num(['consultants', 'everyDays'], $any($event.target).value)" /></div>
            <div><label for="rc-max" class="label text-xs">Relances au plus</label><input id="rc-max" type="number" min="1" max="10" class="input py-1.5" [value]="d.consultants.max" (change)="num(['consultants', 'max'], $any($event.target).value)" /></div>
          </div>
        </section>

        <section class="card p-4" aria-labelledby="rel-valideurs">
          <h2 id="rel-valideurs" class="mb-3 text-base font-semibold">Valideurs clients</h2>
          <label class="mb-2 flex items-start gap-2 text-sm"><input type="checkbox" class="mt-0.5 h-4 w-4 accent-orchid" [checked]="d.validators.enabled" (change)="set(['validators', 'enabled'], $any($event.target).checked)" /><span>Relancer les validations en attente<span class="block text-xs text-ink-soft">Nouveau lien envoyé, l’ancien devient invalide.</span></span></label>
          <div class="mt-3 grid grid-cols-3 gap-3">
            <div><label for="rv-after" class="label text-xs">Après (j. ouvrés)</label><input id="rv-after" type="number" min="1" max="10" class="input py-1.5" [value]="d.validators.afterDays" (change)="num(['validators', 'afterDays'], $any($event.target).value)" /></div>
            <div><label for="rv-every" class="label text-xs">Puis tous les</label><input id="rv-every" type="number" min="1" max="10" class="input py-1.5" [value]="d.validators.everyDays" (change)="num(['validators', 'everyDays'], $any($event.target).value)" /></div>
            <div><label for="rv-max" class="label text-xs">Au plus</label><input id="rv-max" type="number" min="1" max="10" class="input py-1.5" [value]="d.validators.max" (change)="num(['validators', 'max'], $any($event.target).value)" /></div>
          </div>
        </section>

        <section class="card p-4" aria-labelledby="rel-factures">
          <h2 id="rel-factures" class="mb-3 text-base font-semibold">Factures impayées</h2>
          <label class="mb-2 flex items-start gap-2 text-sm"><input type="checkbox" class="mt-0.5 h-4 w-4 accent-orchid" [checked]="d.invoices.enabled" (change)="set(['invoices', 'enabled'], $any($event.target).checked)" /><span>Rappeler les factures échues<span class="block text-xs text-ink-soft">À l’email de facturation du client.</span></span></label>
          <div class="mt-3 grid grid-cols-3 gap-3">
            <div><label for="ri-after" class="label text-xs">Après l’échéance (jours)</label><input id="ri-after" type="number" min="0" max="60" class="input py-1.5" [value]="d.invoices.afterDueDays" (change)="num(['invoices', 'afterDueDays'], $any($event.target).value, 0)" /></div>
            <div><label for="ri-every" class="label text-xs">Puis tous les (jours)</label><input id="ri-every" type="number" min="1" max="60" class="input py-1.5" [value]="d.invoices.everyDays" (change)="num(['invoices', 'everyDays'], $any($event.target).value)" /></div>
            <div><label for="ri-max" class="label text-xs">Au plus</label><input id="ri-max" type="number" min="1" max="10" class="input py-1.5" [value]="d.invoices.max" (change)="num(['invoices', 'max'], $any($event.target).value)" /></div>
          </div>
        </section>
      </div>

      <div class="mt-3 flex flex-wrap items-center gap-3">
        <label class="flex items-center gap-2 text-sm"><input type="checkbox" class="h-4 w-4 accent-orchid" [checked]="d.copyAdmin" (change)="set(['copyAdmin'], $any($event.target).checked)" /> Me prévenir par email après la dernière relance d’une série, ou en cas de problème</label>
        @if (dirty()) {
          <span class="ml-auto flex gap-2">
            <button type="button" class="btn-secondary" (click)="cancel()">Annuler</button>
            <button type="button" class="btn-primary" (click)="save()" [disabled]="busy()">Enregistrer les réglages</button>
          </span>
        }
      </div>

      <section class="card mt-4 overflow-hidden" aria-labelledby="rel-apercu">
        <div class="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
          <h2 id="rel-apercu" class="flex-1 text-base font-semibold">Prévues aujourd’hui @if (preview(); as p) { <span class="text-sm font-normal text-ink-soft">· {{ date(p.today) }}</span> }</h2>
          <button type="button" class="btn-primary py-1.5" (click)="runNow()" [disabled]="busy() || !canRun()" [title]="runHint()"><ng-icon name="lucideSend" size="15" aria-hidden="true" /> Envoyer maintenant</button>
        </div>
        @if (preview(); as p) {
          @if (!p.workingDay) { <p class="px-4 pt-3 text-sm text-ink-soft">Jour non ouvré : rien ne part aujourd’hui.</p> }
          @for (w of p.warnings; track w) { <p class="mx-4 mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{{ w }}</p> }
          <ul class="divide-y divide-slate-100">
            @for (r of p.planned; track r.series) {
              <li class="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
                <span class="rounded-full px-2 py-0.5 text-xs font-semibold" [class]="kindClasses[r.kind]">{{ kindLabels[r.kind] }}</span>
                <span class="min-w-48 flex-1">{{ r.label }}<span class="block text-xs text-ink-soft">à {{ r.to }}</span></span>
                <span class="text-xs text-ink-soft">relance {{ r.rank }}/{{ r.max }}</span>
              </li>
            } @empty {
              <li class="px-4 py-6 text-sm text-ink-soft">Aucune relance due aujourd’hui.</li>
            }
          </ul>
          @if (!p.enabled && p.planned.length) { <p class="border-t border-slate-100 px-4 py-2.5 text-xs text-ink-soft">Aperçu seulement : activez les relances pour qu’elles partent.</p> }
        }
      </section>

      <section class="card mt-4 overflow-x-auto" aria-labelledby="rel-journal">
        <h2 id="rel-journal" class="px-4 pt-4 pb-2 text-base font-semibold">Journal des relances envoyées</h2>
        <table class="w-full min-w-[40rem] text-sm">
          <thead class="bg-slate-50 text-left text-xs text-ink-soft">
            <tr><th scope="col" class="px-4 py-2.5 font-medium">Envoyée le</th><th scope="col" class="px-3 py-2.5 font-medium">Type</th><th scope="col" class="px-3 py-2.5 font-medium">Objet</th><th scope="col" class="px-3 py-2.5 font-medium">Destinataire</th><th scope="col" class="px-4 py-2.5 font-medium">Rang</th></tr>
          </thead>
          <tbody>
            @for (h of history(); track h.series + h.rank) {
              <tr class="border-t border-slate-100">
                <td class="px-4 py-2.5 text-ink-soft">{{ when(h.sentAt) }}</td>
                <td class="px-3 py-2.5"><span class="rounded-full px-2 py-0.5 text-xs font-semibold" [class]="kindClasses[h.kind]">{{ kindLabels[h.kind] }}</span></td>
                <td class="px-3 py-2.5">{{ h.label }}</td>
                <td class="px-3 py-2.5 text-ink-soft">{{ h.to }}</td>
                <td class="px-4 py-2.5" [class.font-semibold]="h.rank === h.max">{{ h.rank }}/{{ h.max }}</td>
              </tr>
            } @empty {
              <tr><td colspan="5" class="px-4 py-8 text-center text-ink-soft">Aucune relance envoyée pour l’instant.</td></tr>
            }
          </tbody>
        </table>
      </section>
    }
  `,
})
export class AdminReminders implements OnInit {
  private readonly api = inject(Api);
  private readonly confirm = inject(Confirm);
  protected readonly kindLabels = REMINDER_KIND_LABELS;
  protected readonly kindClasses = KIND_CLASSES;
  protected readonly date = frDate;
  protected readonly when = parisDateTime;
  protected readonly consultantChecks = [
    { key: 'monthEnd' as const, label: 'Rappel de fin de mois', hint: 'La veille du dernier jour ouvré, si le CRA n’est pas soumis.' },
    { key: 'overdue' as const, label: 'CRA en retard', hint: 'À la date limite de soumission, puis selon la cadence.' },
    { key: 'rejected' as const, label: 'CRA rejeté à corriger', hint: 'Le jour ouvré suivant le rejet, puis selon la cadence.' },
  ];

  private readonly saved = signal<ReminderSettings | null>(null);
  protected readonly draft = signal<ReminderSettings | null>(null);
  protected readonly preview = signal<ReminderPreview | null>(null);
  protected readonly history = signal<SentReminder[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly info = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected readonly dirty = computed(() => JSON.stringify(this.draft()) !== JSON.stringify(this.saved()));
  protected readonly canRun = computed(() => !!this.saved()?.enabled && !!this.preview()?.workingDay && !this.dirty());
  protected readonly runHint = computed(() =>
    !this.saved()?.enabled ? 'Activez et enregistrez d’abord les relances' : !this.preview()?.workingDay ? 'Jour non ouvré' : this.dirty() ? 'Enregistrez d’abord les réglages' : '',
  );

  async ngOnInit(): Promise<void> {
    try {
      const [settings, preview, history] = await Promise.all([this.api.reminderSettings(), this.api.reminderPreview(), this.api.reminderHistory()]);
      this.saved.set(settings);
      this.draft.set(structuredClone(settings));
      this.preview.set(preview);
      this.history.set(history);
    } catch (err) {
      this.error.set(apiError(err).error);
    }
  }

  protected set(path: string[], value: unknown): void {
    const next = structuredClone(this.draft()!) as unknown as Record<string, Record<string, unknown>>;
    if (path.length === 1) (next as Record<string, unknown>)[path[0]] = value;
    else next[path[0]][path[1]] = value;
    this.draft.set(next as unknown as ReminderSettings);
    this.info.set(null);
  }

  protected num(path: NumberPath, raw: string, min = 1): void {
    const n = Math.round(Number(raw));
    this.set(path, Number.isFinite(n) ? Math.max(min, n) : min);
  }

  protected cancel(): void {
    this.draft.set(structuredClone(this.saved()!));
  }

  private async refresh(): Promise<void> {
    const [preview, history] = await Promise.all([this.api.reminderPreview(), this.api.reminderHistory()]);
    this.preview.set(preview);
    this.history.set(history);
  }

  async save(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const s = await this.api.saveReminderSettings(this.draft()!);
      this.saved.set(s);
      this.draft.set(structuredClone(s));
      await this.refresh();
      this.info.set(s.enabled ? 'Réglages enregistrés : les relances partiront au prochain passage.' : 'Réglages enregistrés. Les relances restent désactivées.');
    } catch (err) {
      const e = apiError(err);
      this.error.set(e.details?.length ? `${e.error} : ${e.details.join(' ; ')}` : e.error);
    } finally {
      this.busy.set(false);
    }
  }

  async runNow(): Promise<void> {
    const n = this.preview()?.planned.length ?? 0;
    const ok = await this.confirm.ask({ title: 'Envoyer les relances maintenant ?', message: `${n} relance${n > 1 ? 's' : ''} prévue${n > 1 ? 's' : ''} aujourd’hui. Elles ne repartiront pas au passage automatique.`, confirmLabel: 'Envoyer' });
    if (!ok) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const r = await this.api.runReminders();
      await this.refresh();
      this.info.set(r.skipped ?? `${r.sent.length} relance${r.sent.length > 1 ? 's' : ''} envoyée${r.sent.length > 1 ? 's' : ''}${r.failed.length ? `, ${r.failed.length} en échec` : ''}.`);
    } catch (err) {
      this.error.set(apiError(err).error);
    } finally {
      this.busy.set(false);
    }
  }
}
