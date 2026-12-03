import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideIcons } from '@ng-icons/core';
import { addMonths, monthOf, todayInParis } from '@shared/dates';
import type { RoadmapProject } from '@shared/feuille-de-route';
import { APP_ICONS } from '../../ui/icons';
import { ProjectRoadmap } from './project-roadmap';

const tick = () => new Promise((r) => setTimeout(r));
const m0 = monthOf(todayInParis());
const d = (offset: number, day: string) => `${addMonths(m0, offset)}-${day}`;
const base = (over: Partial<RoadmapProject>): RoadmapProject => ({
  id: 'x', name: 'X', client: 'Client Alpha', lead: 'Jean Dupont', kind: 'BUILD', status: 'EN_COURS', weather: 'SOLEIL', progress: 30,
  startDate: d(-1, '01'), endDate: d(2, '28'), milestones: [], dependsOn: [], ...over,
});
const PROJECTS = [
  base({ id: 'audit', name: 'Audit', client: 'Client Beta', startDate: d(-1, '01'), endDate: d(1, '15') }),
  base({ id: 'migr', name: 'Migration', client: 'Client Beta', startDate: d(0, '10'), endDate: d(4, '28'), dependsOn: ['audit'], milestones: [{ id: 'j1', label: 'Bascule', date: d(3, '15'), done: false }] }),
  base({ id: 'tma', name: 'TMA', kind: 'RUN', status: 'CLOS', startDate: d(-3, '01'), endDate: d(-1, '28') }),
];

describe('Feuille de route', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), provideIcons(APP_ICONS)] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  async function render() {
    const f = TestBed.createComponent(ProjectRoadmap);
    await f.whenStable();
    http.expectOne('/api/admin/projects/roadmap').flush(PROJECTS);
    await tick();
    await f.whenStable();
    return { f, el: f.nativeElement as HTMLElement };
  }
  const bar = (el: HTMLElement, name: string) => el.querySelector<HTMLButtonElement>(`button[aria-label^="${name},"]`)!;

  it('regroupe par client, signale un démarrage avant la fin du prédécesseur, affiche les jalons', async () => {
    const { el } = await render();
    expect([...el.querySelectorAll('h3')].map((h) => h.textContent!.trim())).toEqual(['Client Alpha', 'Client Beta']);
    expect(bar(el, 'Migration').getAttribute('aria-label')).toContain('démarre avant la fin de Audit');
    expect(bar(el, 'Audit').getAttribute('aria-label')).not.toContain('démarre');
    expect(el.querySelector('[title^="Bascule"]')).not.toBeNull();
  });

  it('masque les projets clos et regroupe par statut', async () => {
    const { f, el } = await render();
    el.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
    await f.whenStable();
    expect(bar(el, 'TMA')).toBeNull();
    const select = el.querySelector<HTMLSelectElement>('select')!;
    select.value = 'status';
    select.dispatchEvent(new Event('change'));
    await f.whenStable();
    expect([...el.querySelectorAll('h3')].map((h) => h.textContent!.trim())).toEqual(['En cours']);
  });

  it('clavier : → décale d’une semaine, Maj + ← raccourcit la fin ; enregistrement', async () => {
    const { f, el } = await render();
    bar(el, 'Audit').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    const move = http.expectOne({ method: 'PATCH', url: '/api/admin/projects/audit' });
    expect(move.request.body).toEqual({ startDate: d(-1, '08'), endDate: d(1, '22') });
    move.flush({});
    await tick();
    await f.whenStable();
    expect(bar(el, 'Audit').getAttribute('aria-label')).toContain(`au 22/`);

    bar(el, 'Audit').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true, bubbles: true }));
    const resize = http.expectOne({ method: 'PATCH', url: '/api/admin/projects/audit' });
    expect(resize.request.body).toEqual({ startDate: d(-1, '08'), endDate: d(1, '15') });
    resize.flush({ error: 'Refusé' }, { status: 400, statusText: 'Bad Request' });
    await tick();
    await f.whenStable();
    expect(bar(el, 'Audit').getAttribute('aria-label')).toContain('au 22/'); // restauré
    expect(el.textContent).toContain('Refusé');
  });

  it('Entrée sélectionne le projet et affiche son détail', async () => {
    const { f, el } = await render();
    bar(el, 'Migration').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await f.whenStable();
    const panel = el.querySelector('[aria-label="Projet sélectionné"]')!;
    expect(panel.textContent).toContain('Bascule');
    expect(panel.textContent).toContain('Audit');
  });
});
