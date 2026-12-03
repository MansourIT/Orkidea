import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideIcons } from '@ng-icons/core';
import type { Expense, ExpenseList } from '@shared/frais';
import { Confirm } from '../../ui/confirm-dialog';
import { APP_ICONS } from '../../ui/icons';
import { ExpensesPanel } from './expenses-panel';
import { TimesheetStore } from './timesheet.store';
import { MONTH } from './test-data';

const tick = () => new Promise((r) => setTimeout(r));
const TRAIN: Expense = {
  id: 'x1', date: '2026-11-12', category: 'TRANSPORT', description: 'Train Paris–Lyon', amountTtc: 120_00, vat: 20_00, amountHt: 100_00,
  missionId: 'm-alpha', mission: 'Projet Alpha', rebillable: true, receipt: null,
};
const KM: Expense = { ...TRAIN, id: 'x2', date: '2026-11-20', category: 'KILOMETRES', description: 'Trajet site client', amountTtc: 45_60, vat: 0, amountHt: 45_60, rebillable: false, missionId: null, mission: null };

describe('Notes de frais (saisie)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [TimesheetStore, provideHttpClient(), provideHttpClientTesting(), provideIcons(APP_ICONS)] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  async function render(list: Partial<ExpenseList> = {}) {
    const f = TestBed.createComponent(ExpensesPanel);
    f.componentRef.setInput('month', MONTH);
    await f.whenStable();
    http.expectOne(`/api/expenses/${MONTH}`).flush({ month: MONTH, editable: true, expenses: [TRAIN, KM], ...list });
    await tick();
    await f.whenStable();
    return { f, el: f.nativeElement as HTMLElement };
  }
  const button = (el: HTMLElement, text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(text))!;
  const fill = (el: HTMLElement, id: string, value: string) => {
    const i = el.querySelector<HTMLInputElement>(id)!;
    i.value = value;
    i.dispatchEvent(new Event('input'));
  };

  it('liste, totaux et justificatif manquant (pas pour les indemnités kilométriques)', async () => {
    const { el } = await render();
    expect(el.textContent).toContain('Train Paris–Lyon');
    expect(el.textContent).toContain('Projet Alpha · refacturée');
    expect(el.textContent).toMatch(/Total TTC\s*165,60/);
    expect(el.textContent).toMatch(/Refacturé HT 100,00/);
    expect(el.querySelectorAll('li .bg-amber-50')).toHaveLength(1); // le train, pas le trajet en voiture
    expect(el.textContent).toContain('1 justificatif manquant');
  });

  it('ajout : montants en euros convertis en centimes', async () => {
    const { f, el } = await render({ expenses: [] });
    expect(el.textContent).toContain('Aucune dépense ce mois-ci');
    button(el, 'Ajouter une dépense').click();
    await f.whenStable();
    fill(el, '#fr-date', '2026-11-05');
    fill(el, '#fr-desc', 'Déjeuner atelier');
    fill(el, '#fr-ttc', '24,50');
    fill(el, '#fr-vat', '2,23');
    const done = f.componentInstance.save();
    await tick();
    const post = http.expectOne({ method: 'POST', url: `/api/expenses/${MONTH}` });
    expect(post.request.body).toEqual({ date: '2026-11-05', category: 'TRANSPORT', description: 'Déjeuner atelier', amountTtc: 24_50, vat: 2_23, missionId: null, rebillable: false }); // missions : celles du CRA chargé (aucune ici)
    post.flush({ ...TRAIN, id: 'x3' });
    await tick();
    http.expectOne(`/api/expenses/${MONTH}`).flush({ month: MONTH, editable: true, expenses: [{ ...TRAIN, id: 'x3', description: 'Déjeuner atelier' }] });
    await done;
    await f.whenStable();
    expect(el.querySelector('form')).toBeNull();
    expect(el.textContent).toContain('Déjeuner atelier');
  });

  it('saisie invalide : erreurs affichées sans appel', async () => {
    const { f, el } = await render({ expenses: [] });
    button(el, 'Ajouter une dépense').click();
    await f.whenStable();
    fill(el, '#fr-date', '2026-12-01');
    fill(el, '#fr-desc', 'Hôtel');
    fill(el, '#fr-ttc', '80');
    fill(el, '#fr-vat', '90');
    await f.componentInstance.save();
    await f.whenStable();
    expect(el.querySelector('[role=alert]')?.textContent).toContain('La date doit être dans le mois du CRA');
    expect(el.querySelector('[role=alert]')?.textContent).toContain('TVA invalide');
  });

  it('CRA soumis : lecture seule', async () => {
    const { el } = await render({ editable: false });
    expect(button(el, 'Ajouter une dépense')).toBeUndefined();
    expect(el.querySelector('input[type=file]')).toBeNull();
    expect(el.textContent).toContain('ne sont plus modifiables');
  });

  it('suppression confirmée', async () => {
    const { f, el } = await render();
    vi.spyOn(TestBed.inject(Confirm), 'ask').mockResolvedValue(true);
    el.querySelector<HTMLButtonElement>('button[aria-label="Supprimer Train Paris–Lyon"]')!.click();
    await tick();
    http.expectOne({ method: 'DELETE', url: `/api/expenses/${MONTH}/x1` }).flush({ ok: true });
    await tick();
    http.expectOne(`/api/expenses/${MONTH}`).flush({ month: MONTH, editable: true, expenses: [KM] });
    await tick();
    await f.whenStable();
    expect(el.textContent).not.toContain('Train Paris–Lyon');
  });
});
