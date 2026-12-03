import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { provideIcons } from '@ng-icons/core';
import type { ProjectSummary } from '@shared/projets';
import { APP_ICONS } from '../../ui/icons';
import { AdminProjects } from './admin-projects';

const tick = () => new Promise((r) => setTimeout(r));
const base = (over: Partial<ProjectSummary>): ProjectSummary => ({
  id: 'p1', name: 'Projet', clientId: 'c1', client: 'Client Alpha', leadId: null, lead: null, kind: 'BUILD', status: 'EN_COURS', weather: 'SOLEIL',
  progress: 50, startDate: '2026-10-01', endDate: '2027-03-31', description: null, value: null, risk: null, updatedAt: '',
  totals: { budget: 100_000_00, committed: 0, real: 40_000_00, remaining: 60_000_00, landing: 100_000_00 }, consumedPct: 40, alerts: [], ...over,
});
const PROJECTS = [
  base({ id: 'p1', name: 'Refonte' }),
  base({ id: 'p2', name: 'Data', weather: 'ORAGE', progress: 10, consumedPct: 60, totals: { budget: 50_000_00, committed: 0, real: 30_000_00, remaining: 30_000_00, landing: 60_000_00 }, alerts: [{ kind: 'DERIVE', message: '' }, { kind: 'DEPASSEMENT', message: '' }] }),
  base({ id: 'p3', name: 'Ancien', status: 'CLOS', totals: { budget: 10_000_00, committed: 0, real: 10_000_00, remaining: 0, landing: 10_000_00 } }),
];

describe('Portefeuille de projets', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), provideIcons(APP_ICONS)] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  async function render() {
    const f = TestBed.createComponent(AdminProjects);
    await f.whenStable();
    http.expectOne('/api/admin/projects').flush(PROJECTS);
    http.expectOne('/api/admin/clients').flush([{ id: 'c1', name: 'Client Alpha' }]);
    http.expectOne('/api/admin/users').flush([{ id: 'u1', name: 'Jean Dupont', email: 'j@x.fr', role: 'consultant', active: true }]);
    await tick();
    await f.whenStable();
    return { f, el: f.nativeElement as HTMLElement };
  }
  const text = (el: HTMLElement) => el.textContent!.replace(/\s+/g, ' ');

  it('indicateurs sur les projets non clos, projet en dérive signalé', async () => {
    const { el } = await render();
    expect(text(el)).toContain('150 000 €'); // budget actif
    expect(text(el)).toContain('70 000 €'); // consommé actif
    expect(text(el)).toContain('+10 000 € au-dessus du budget');
    expect(text(el)).toMatch(/1 projet\s*Data/);
    expect(el.querySelectorAll('tbody tr')).toHaveLength(3);
  });

  it('filtre par statut et vue cartes', async () => {
    const { f, el } = await render();
    [...el.querySelectorAll<HTMLButtonElement>('[aria-label="Filtrer par statut"] button')].find((b) => b.textContent!.includes('Clos'))!.click();
    await f.whenStable();
    expect([...el.querySelectorAll('tbody tr')].map((r) => r.textContent)).toEqual([expect.stringContaining('Ancien')]);
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Cartes')!.click();
    await f.whenStable();
    expect(el.querySelectorAll('ul li a')).toHaveLength(1);
  });

  it('création : contrôle des dates, puis ouverture du projet', async () => {
    const { f, el } = await render();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('Nouveau projet'))!.click();
    await f.whenStable();
    const form = f.componentInstance['form'];
    form.patchValue({ name: 'Portail RH', clientId: 'c1', startDate: '2027-01-10', endDate: '2026-12-01' });
    await f.componentInstance.create();
    await f.whenStable();
    expect(text(el)).toContain('La fin doit être postérieure au début.');
    http.expectNone('/api/admin/projects');

    form.patchValue({ endDate: '2027-08-31' });
    const done = f.componentInstance.create();
    const req = http.expectOne({ method: 'POST', url: '/api/admin/projects' });
    expect(req.request.body).toEqual({ name: 'Portail RH', clientId: 'c1', leadId: null, kind: 'BUILD', startDate: '2027-01-10', endDate: '2027-08-31' });
    req.flush({ id: 'p9' });
    await done;
    expect(navigate).toHaveBeenCalledWith(['/admin/projets', 'p9']);
  });
});
