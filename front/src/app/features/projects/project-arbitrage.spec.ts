import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { provideIcons } from '@ng-icons/core';
import type { ProjectRequest } from '@shared/arbitrage';
import type { ProjectSummary } from '@shared/projets';
import { APP_ICONS } from '../../ui/icons';
import { ProjectArbitrage } from './project-arbitrage';

const tick = () => new Promise((r) => setTimeout(r));
const req = (over: Partial<ProjectRequest>): ProjectRequest => ({
  id: 'r', title: 'Demande', clientId: null, client: null, requester: null, description: null, kind: 'BUILD', estimatedBudget: 0, wishedStart: null,
  value: 3, urgency: 3, risk: 3, status: 'NOUVELLE', decisionNote: null, projectId: null, createdAt: '2026-12-01', decidedAt: null, score: 50, ...over,
});
const REQUESTS = [
  req({ id: 'r1', title: 'Portail client', client: 'Client Alpha', value: 5, urgency: 4, risk: 2, score: 85, estimatedBudget: 45_000_00 }),
  req({ id: 'r2', title: 'Intranet', value: 2, risk: 4, score: 30, status: 'A_L_ETUDE' }),
  req({ id: 'r3', title: 'Ancienne', status: 'REFUSEE', decisionNote: 'Hors périmètre', score: 40 }),
];
const HISTORY = [
  { id: 'e1', requestId: 'r3', requestTitle: 'Ancienne', action: 'REFUS', note: 'Hors périmètre', projectId: null, actor: 'Admin Orkidea', createdAt: '2026-12-02T10:15:00.000Z' },
  { id: 'e2', requestId: 'r3', requestTitle: 'Ancienne', action: 'CREATION', note: null, projectId: null, actor: 'Admin Orkidea', createdAt: '2026-12-01T09:00:00.000Z' },
];
const project = (over: Partial<ProjectSummary>) => ({ id: 'p', name: 'P', status: 'EN_COURS', value: null, risk: null, ...over }) as ProjectSummary;
const PROJECTS = [project({ id: 'p1', name: 'Data platform', value: 4, risk: 5 }), project({ id: 'p2', name: 'Non évalué' }), project({ id: 'p3', name: 'Clos', status: 'CLOS', value: 5, risk: 1 })];

describe('Arbitrage', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), provideIcons(APP_ICONS)] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  async function render() {
    const f = TestBed.createComponent(ProjectArbitrage);
    await f.whenStable();
    http.expectOne('/api/admin/project-requests').flush(REQUESTS);
    http.expectOne('/api/admin/projects').flush(PROJECTS);
    http.expectOne('/api/admin/clients').flush([{ id: 'c1', name: 'Client Alpha' }]);
    http.expectOne((r) => r.url === '/api/admin/project-requests/history').flush(HISTORY);
    await tick();
    await f.whenStable();
    return { f, el: f.nativeElement as HTMLElement };
  }
  const cellText = (el: HTMLElement, v: number, r: number) => el.querySelector(`[role="cell"][aria-label^="Valeur ${v}, risque ${r} "]`)!.textContent!.trim();
  const button = (el: HTMLElement, text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;

  it('matrice : projets évalués non clos et demandes ouvertes à leur place', async () => {
    const { el } = await render();
    expect(cellText(el, 4, 5)).toBe('Data platform');
    expect(cellText(el, 5, 2)).toBe('Portail client (demande)'); // précision lue par les lecteurs d’écran
    expect(cellText(el, 2, 4)).toBe('Intranet (demande)');
    expect(cellText(el, 5, 1)).toBe(''); // projet clos absent
    expect(el.textContent).toContain('1 projet sans valeur ni risque');
    expect(el.textContent).toContain('2 à arbitrer');
  });

  it('refus : motif obligatoire, puis envoi', async () => {
    const { f, el } = await render();
    el.querySelectorAll<HTMLElement>('ul.divide-y > li')[0].querySelector<HTMLButtonElement>('button.btn-secondary')!.click();
    await f.whenStable();
    const form = el.querySelector<HTMLFormElement>('form[aria-label="Refuser la demande"]')!;
    form.dispatchEvent(new Event('submit'));
    await f.whenStable();
    expect(el.textContent).toContain('Indiquez le motif du refus.');
    (form.elements.namedItem('note') as HTMLInputElement).value = 'Budget 2027 bouclé';
    form.dispatchEvent(new Event('submit'));
    const r = http.expectOne({ method: 'POST', url: '/api/admin/project-requests/r1/decision' });
    expect(r.request.body).toEqual({ status: 'REFUSEE', note: 'Budget 2027 bouclé' });
    r.flush(REQUESTS[0]);
    await tick();
    http.expectOne('/api/admin/project-requests').flush(REQUESTS);
    http.expectOne((x) => x.url === '/api/admin/project-requests/history').flush(HISTORY);
  });

  it('historique des arbitrages, du plus récent au plus ancien', async () => {
    const { el } = await render();
    const items = [...el.querySelectorAll('section[aria-labelledby="historique-titre"] li')].map((li) => li.textContent!.replace(/\s+/g, ' ').trim());
    expect(items[0]).toContain('Refusée : Ancienne – Hors périmètre');
    expect(items[0]).toContain('02/12/2026 11:15'); // heure de Paris
    expect(items[1]).toContain('Demande créée : Ancienne');
  });

  it('acceptation : dates du projet, puis ouverture du projet créé', async () => {
    const { f, el } = await render();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    button(el, 'Accepter…').click();
    await f.whenStable();
    const form = el.querySelector<HTMLFormElement>('form[aria-label="Accepter la demande"]')!;
    (form.elements.namedItem('start') as HTMLInputElement).value = '2027-02-01';
    (form.elements.namedItem('end') as HTMLInputElement).value = '2027-07-31';
    form.dispatchEvent(new Event('submit'));
    const r = http.expectOne({ method: 'POST', url: '/api/admin/project-requests/r1/accept' });
    expect(r.request.body).toEqual({ startDate: '2027-02-01', endDate: '2027-07-31', note: null });
    r.flush({ projectId: 'p9' });
    await tick();
    expect(navigate).toHaveBeenCalledWith(['/admin/projets', 'p9']);
  });

  it('nouvelle demande : budget en euros, notes de 1 à 5', async () => {
    const { f, el } = await render();
    button(el, 'Nouvelle demande').click();
    await f.whenStable();
    f.componentInstance['form'].patchValue({ title: 'Appli mobile', clientId: 'c1', budget: '12 500,50', value: 4, urgency: 5, risk: 2 });
    const done = f.componentInstance.create();
    const r = http.expectOne({ method: 'POST', url: '/api/admin/project-requests' });
    expect(r.request.body).toMatchObject({ title: 'Appli mobile', clientId: 'c1', estimatedBudget: 12_500_50, value: 4, urgency: 5, risk: 2 });
    r.flush(req({}));
    await tick();
    http.expectOne('/api/admin/project-requests').flush(REQUESTS);
    http.expectOne((x) => x.url === '/api/admin/project-requests/history').flush(HISTORY);
    await done;
  });
});
