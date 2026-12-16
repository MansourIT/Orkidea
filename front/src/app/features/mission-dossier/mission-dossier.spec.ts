import { Dialog } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideIcons } from '@ng-icons/core';
import type { MissionDossier, TodoItem } from '@shared/suivi';
import { APP_ICONS } from '../../ui/icons';
import { AdminTodo } from './admin-todo';
import { MissionDossierPage } from './mission-dossier-page';

const tick = () => new Promise((r) => setTimeout(r));

const DOSSIER: MissionDossier = {
  mission: {
    id: 'm1', label: 'Factory .NET', client: 'Altarea', clientId: 'c1', consultant: 'Siham K', consultantId: 'u1',
    startDate: '2026-11-02', endDate: '2026-12-31', tjm: 550, active: true, clientValidation: true, validatorName: 'Kaïs M',
  },
  steps: [
    { id: 'mission', label: 'Mission', state: 'FAIT', detail: 'créée' },
    { id: 'contrat', label: 'Contrat', state: 'EN_COURS', detail: 'envoyé le 20/11/2026, à signer' },
    { id: 'acces', label: 'Accès consultant', state: 'A_FAIRE', detail: 'à inviter' },
    { id: 'cra', label: 'CRA novembre 2026', state: 'EN_COURS', detail: 'saisie en cours' },
    { id: 'facture', label: 'Facture novembre 2026', state: 'A_VENIR', detail: 'après validation du CRA' },
    { id: 'transmission', label: 'Facture électronique', state: 'A_VENIR', detail: 'transmission à la PA (à venir)' },
  ],
  referenceMonth: '2026-11',
  billableMonth: null,
  next: { kind: 'ACCES_A_ENVOYER', severity: 'moyenne', title: 'Accès de Siham K à envoyer', detail: 'Altarea · Factory .NET · Siham K', missionId: 'm1', link: { path: '/admin/missions/m1' }, actionLabel: 'Inviter' },
  contract: { id: 'k1', number: 'CS-2026-014', status: 'ENVOYE', template: 'Portage', issuedAt: '2026-11-20T10:00:00Z', sentAt: '2026-11-20T10:00:00Z', signedOn: null, signature: null },
  access: { email: 'siham@orkidea.fr', invitedAt: null, lastLoginAt: null, inviteOnSignature: false },
  timesheets: [{ month: '2026-11', status: 'BROUILLON', days: 12 }],
  invoices: [],
  journal: [{ at: '2026-11-20T10:00:00Z', text: 'Envoyé pour signature à Kaïs M <k@altarea.fr>' }],
};

describe('Suivi des missions', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), provideIcons(APP_ICONS)] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    TestBed.inject(Dialog).closeAll();
    http.verify();
  });

  it('« À faire » : actions urgentes d’abord, lien vers l’action et vers le dossier', async () => {
    const f = TestBed.createComponent(AdminTodo);
    f.detectChanges();
    const items: TodoItem[] = [
      { kind: 'FACTURE_A_GENERER', severity: 'haute', title: 'Facture de octobre 2026 à générer', detail: 'Altarea · Factory · Siham', missionId: 'm1', link: { path: '/admin', query: { onglet: 'factures' } }, actionLabel: 'Générer' },
      { kind: 'BROUILLON_MISSION', severity: 'info', title: 'Mission en cours de création', detail: 'Client Beta', missionId: null, link: { path: '/admin/nouvelle-mission', query: { brouillon: 'd1' } }, actionLabel: 'Reprendre' },
    ];
    http.expectOne('/api/admin/mission-workflow/todo').flush(items);
    await tick();
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    expect(el.textContent).toContain('1 action urgente');
    const links = [...el.querySelectorAll('li a')].map((a) => [a.textContent!.trim(), a.getAttribute('href')]);
    expect(links).toEqual([
      ['Dossier', '/admin/missions/m1'],
      ['Générer', '/admin?onglet=factures'],
      ['Reprendre', '/admin/nouvelle-mission?brouillon=d1'],
    ]);
  });

  it('« À faire » vide : message rassurant', async () => {
    const f = TestBed.createComponent(AdminTodo);
    f.detectChanges();
    http.expectOne('/api/admin/mission-workflow/todo').flush([]);
    await tick();
    await f.whenStable();
    expect((f.nativeElement as HTMLElement).textContent).toContain('Rien à faire pour le moment');
  });

  it('dossier : étapes, prochaine action (invitation sur place), cartes', async () => {
    const f = TestBed.createComponent(MissionDossierPage);
    f.componentRef.setInput('id', 'm1');
    f.detectChanges();
    http.expectOne('/api/admin/mission-workflow/missions/m1').flush(DOSSIER);
    await tick();
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('h1')!.textContent).toContain('Factory .NET');
    const steps = [...el.querySelectorAll('ol[aria-label="Avancement de la mission"] li')].map((li) => li.textContent!.replace(/\s+/g, ' ').trim());
    expect(steps[1]).toBe('Contrat : envoyé le 20/11/2026, à signer (en cours)');
    expect(steps[2]).toBe('Accès consultant : à inviter (à faire)');
    expect(el.textContent).toContain('Prochaine action : Accès de Siham K à envoyer.');
    expect(el.textContent).toContain('CS-2026-014');
    expect(el.textContent).toContain('Validation : par Kaïs M.');

    // L'action proposée invite le consultant sans quitter le dossier.
    [...el.querySelectorAll('button')].find((b) => b.textContent!.trim() === 'Inviter')!.click();
    const req = http.expectOne({ method: 'POST', url: '/api/admin/mission-workflow/missions/m1/invite' });
    expect(req.request.body).toEqual({ when: 'maintenant' });
    req.flush({ ...DOSSIER, next: null, access: { ...DOSSIER.access, invitedAt: '2026-12-02T10:00:00Z' } });
    await tick();
    await f.whenStable();
    expect(el.textContent).toContain('envoyée le 02/12/2026');
    expect(el.textContent).toContain('Renvoyer l’invitation');
  });

  it('dossier : CRA validé, facture générée en un clic puis ouverte', async () => {
    const f = TestBed.createComponent(MissionDossierPage);
    f.componentRef.setInput('id', 'm1');
    f.detectChanges();
    http.expectOne('/api/admin/mission-workflow/missions/m1').flush({
      ...DOSSIER,
      billableMonth: '2026-10',
      next: { kind: 'FACTURE_A_GENERER', severity: 'haute', title: 'Facture de octobre 2026 à générer', detail: '', missionId: 'm1', link: { path: '/admin', query: { onglet: 'factures' } }, actionLabel: 'Générer' },
    });
    await tick();
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Le CRA de octobre 2026 est validé');
    [...el.querySelectorAll('button')].find((b) => b.textContent!.trim() === 'Générer')!.click();
    const req = http.expectOne({ method: 'POST', url: '/api/admin/invoices' });
    expect(req.request.body).toEqual({ missionId: 'm1', month: '2026-10' });
    req.flush({ id: 'f1' });
    await tick();
  });
});
