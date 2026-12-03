import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideIcons } from '@ng-icons/core';
import type { CommitteeReport } from '@shared/comite';
import { APP_ICONS } from '../../ui/icons';
import { ProjectCommittee } from './project-committee';

const tick = () => new Promise((r) => setTimeout(r));
const REPORT: CommitteeReport = {
  date: '2026-12-03',
  days: 30,
  totals: { projects: 2, budget: 200_000_00, real: 120_000_00, landing: 215_000_00 },
  weather: { SOLEIL: 1, NUAGES: 0, ORAGE: 1 },
  projects: [
    { id: 'p1', name: 'Data platform', client: 'Client Gamma', lead: 'Thomas Moreau', kind: 'BUILD', status: 'EN_COURS', weather: 'ORAGE', progress: 35, endDate: '2027-05-31', budget: 150_000_00, real: 98_000_00, landing: 172_500_00, consumedPct: 65, alerts: [{ kind: 'DERIVE', message: '65 % consommé' }, { kind: 'DEPASSEMENT', message: '+22 500 €' }] },
    { id: 'p2', name: 'TMA', client: 'Client Alpha', lead: null, kind: 'RUN', status: 'EN_COURS', weather: 'SOLEIL', progress: 45, endDate: '2027-12-31', budget: 50_000_00, real: 22_000_00, landing: 42_500_00, consumedPct: 44, alerts: [] },
  ],
  milestones: [{ projectId: 'p1', project: 'Data platform', label: 'Recette', date: '2026-11-28', late: true }],
  requests: [],
  decisions: [{ id: 'e1', requestId: 'r1', requestTitle: 'Portail', action: 'ACCEPTATION', note: 'Validé', projectId: 'p3', actor: 'Admin', createdAt: '2026-12-01T09:00:00Z' }],
};

describe('Synthèse comité', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), provideIcons(APP_ICONS)] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('indicateurs, projets à risque, jalon en retard, décisions ; PDF et période', async () => {
    const f = TestBed.createComponent(ProjectCommittee);
    await f.whenStable();
    http.expectOne((r) => r.url === '/api/admin/committee' && r.params.get('days') === '30').flush(REPORT);
    await tick();
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    const text = el.textContent!.replace(/\s+/g, ' ');
    expect(text).toContain('+15 000 €');
    expect(text).toContain('60 % du budget');
    const rows = [...el.querySelectorAll('tbody tr')].map((r) => r.textContent!.replace(/\s+/g, ' '));
    expect(rows[0]).toContain('Data platform');
    expect(rows[0]).toContain('Dérive');
    expect(rows[0]).toContain('Dépassement');
    expect(text).toContain('28/11/2026 · en retard');
    expect(text).toContain('Acceptée, projet créé : Portail');
    expect(el.querySelector<HTMLAnchorElement>('a[download]')!.getAttribute('href')).toBe('/api/admin/committee/pdf?days=30');

    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === '90 jours')!.click();
    await f.whenStable();
    http.expectOne((r) => r.url === '/api/admin/committee' && r.params.get('days') === '90').flush({ ...REPORT, days: 90 });
    await tick();
    await f.whenStable();
    expect(el.querySelector<HTMLAnchorElement>('a[download]')!.getAttribute('href')).toBe('/api/admin/committee/pdf?days=90');
  });
});
