import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideIcons } from '@ng-icons/core';
import type { Activity } from '@shared/types';
import { APP_ICONS } from '../../ui/icons';
import { ActivityPanel } from './activity-panel';
import { TimesheetStore } from './timesheet.store';
import { ACTIVITIES, CONFIG, MONTH, timesheet } from './test-data';

const [DEV, DOC, CP] = ACTIVITIES;
const MORE: Activity[] = [
  DEV,
  { ...DEV, id: 'a-alpha-reu', label: 'Réunion', code: 'REU', color: '#60A5FA' },
  DOC,
  { ...DOC, id: 'a-beta-dev', label: 'Développement', code: 'BDV', color: '#C084FC' },
  CP,
  { ...CP, id: 'abs-rtt', label: 'RTT', code: 'RTT' },
  { ...CP, id: 'abs-mal', label: 'Maladie', code: 'MAL' },
];

describe('ActivityPanel (palette)', () => {
  let store: TimesheetStore;

  beforeEach(async () => {
    try { localStorage.clear(); } catch { /* sans stockage */ }
    TestBed.configureTestingModule({ providers: [TimesheetStore, provideHttpClient(), provideHttpClientTesting(), provideIcons(APP_ICONS)] });
    store = TestBed.inject(TimesheetStore);
    const http = TestBed.inject(HttpTestingController);
    const done = store.load(MONTH);
    http.expectOne('/api/config').flush(CONFIG);
    http.expectOne((r) => r.url === '/api/activities').flush(MORE);
    http.expectOne(`/api/timesheets/${MONTH}`).flush(timesheet());
    await done;
  });

  async function render() {
    const f = TestBed.createComponent(ActivityPanel);
    await f.whenStable();
    return { f, el: f.nativeElement as HTMLElement };
  }
  const brush = (el: HTMLElement, name: string) => el.querySelector<HTMLButtonElement>(`button[aria-label="Pinceau : ${name}"]`)!;
  const headings = (el: HTMLElement) => [...el.querySelectorAll('h3')].map((h) => h.textContent!.trim());

  it('groupe les activités par mission, puis les absences', async () => {
    const { el } = await render();
    expect(headings(el)).toEqual(['Projet Alpha', 'Projet Beta', 'Absences']);
    expect(brush(el, 'Projet Alpha – Réunion').textContent).toContain('REU');
    expect(el.querySelectorAll('input[type="checkbox"]')).toHaveLength(0); // plus de cases « Partiel »
  });

  it('un seul réglage Journée / ½ journée pilote la quantité du pinceau', async () => {
    const { f, el } = await render();
    brush(el, 'Projet Alpha – Développement').click();
    expect(store.brush()).toEqual({ kind: 'activity', activityId: 'a-alpha-dev', quantity: 1 });
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === '½ journée')!.click();
    await f.whenStable();
    expect(store.brush()).toEqual({ kind: 'activity', activityId: 'a-alpha-dev', quantity: 0.5 });
    expect(brush(el, 'Projet Alpha – Développement').getAttribute('aria-pressed')).toBe('true');
  });

  it('filtre, puis Entrée sélectionne le code exact ; Échap désélectionne', async () => {
    const { f, el } = await render();
    const input = el.querySelector<HTMLInputElement>('#filtre-activites')!;
    input.value = 'rtt';
    input.dispatchEvent(new Event('input'));
    await f.whenStable();
    expect(headings(el)).toEqual(['Absences']);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await f.whenStable();
    expect(store.selectedId()).toBe('abs-rtt');
    expect(input.value).toBe('');

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(store.selectedId()).toBeNull();

    input.value = 'zzz';
    input.dispatchEvent(new Event('input'));
    await f.whenStable();
    expect(el.textContent).toContain('Aucune activité ne correspond.');
  });

  it('propose les activités récentes, mémorisées sur le navigateur', async () => {
    const { f, el } = await render();
    brush(el, 'Projet Beta – Documentation').click();
    brush(el, 'Congés payés').click();
    await f.whenStable();
    const recents = [...el.querySelectorAll('button[aria-label^="Récente"]')].map((b) => b.textContent!.trim());
    expect(recents).toEqual(['CP', 'DOC']);
    expect(JSON.parse(localStorage.getItem('orkidea.activites-recentes')!)).toEqual(['abs-cp', 'a-beta-doc']);
  });
});
