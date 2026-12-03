import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { provideIcons } from '@ng-icons/core';
import { monthOf, todayInParis } from '@shared/dates';
import { APP_ICONS } from '../../ui/icons';
import { AdminLayout, sectionOf } from './admin-layout';

@Component({ template: '<p>contenu</p>' })
class Blank {}

describe('AdminLayout (menu vertical)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'admin', component: Blank }, { path: 'admin/factures/:id', component: Blank }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideIcons(APP_ICONS),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function flushBadges(validated: number, overdue: number) {
    http.expectOne((r) => r.url === '/api/admin/timesheets' && r.params.get('month') === monthOf(todayInParis())).flush({
      month: monthOf(todayInParis()), workingDays: 20, deadline: '2026-12-03',
      rows: Array.from({ length: validated }, (_, i) => ({ consultantId: `u${i}`, consultant: 'X', consultantEmail: 'x@x.fr', id: `t${i}`, status: 'VALIDE', submittedAt: null, validatedAt: null, workedDays: 20, absenceDays: 0, late: false })),
    });
    http.expectOne('/api/admin/invoices').flush(Array.from({ length: overdue }, (_, i) => ({ id: `f${i}`, overdue: true })));
  }

  async function at(url: string) {
    await TestBed.inject(Router).navigateByUrl(url);
    const f = TestBed.createComponent(AdminLayout);
    await f.whenStable();
    return { f, el: f.nativeElement as HTMLElement };
  }

  it('déduit la section de l’adresse, détails compris', () => {
    expect(sectionOf('/admin')).toBe('cra');
    expect(sectionOf('/admin?onglet=missions')).toBe('missions');
    expect(sectionOf('/admin?onglet=inconnu')).toBe('cra');
    expect(sectionOf('/admin/factures/f1')).toBe('factures');
    expect(sectionOf('/admin/modeles/t1')).toBe('contrats');
    expect(sectionOf('/admin/contrats/c1?x=1')).toBe('contrats');
    expect(sectionOf('/admin/projets/p1')).toBe('projets');
  });

  it('menu groupé, section active, pastilles d’action', async () => {
    const { f, el } = await at('/admin?onglet=clients');
    flushBadges(2, 1);
    await new Promise((r) => setTimeout(r));
    await f.whenStable();
    const groups = [...el.querySelectorAll('#menu-admin p')].map((p) => p.textContent!.trim());
    expect(groups).toEqual(['Pilotage', 'Projets', 'Référentiel', 'Commercial', 'Configuration']);
    expect(el.querySelector('[aria-current="page"]')?.textContent).toContain('Clients');
    const links = [...el.querySelectorAll<HTMLAnchorElement>('#menu-admin a')];
    expect(links.find((a) => a.textContent!.includes('Missions'))!.getAttribute('href')).toBe('/admin?onglet=missions');
    expect(links.find((a) => a.textContent!.includes('CRA du mois'))!.getAttribute('href')).toBe('/admin');
    expect(links.find((a) => a.textContent!.includes('CRA du mois'))!.textContent).toContain('2 CRA validés à clôturer');
    expect(links.find((a) => a.textContent!.includes('Factures'))!.textContent).toContain('1 en retard');
  });

  it('page de détail : la section reste active, le fil d’Ariane y ramène', async () => {
    const { f, el } = await at('/admin/factures/f1');
    flushBadges(0, 0);
    await f.whenStable();
    const crumb = el.querySelector<HTMLAnchorElement>('nav[aria-label="Fil d’Ariane"] a')!;
    expect(crumb.textContent).toBe('Factures');
    expect(crumb.getAttribute('href')).toBe('/admin?onglet=factures');
  });

  it('mobile : le menu se déplie depuis un bouton', async () => {
    const { f, el } = await at('/admin?onglet=parametres');
    flushBadges(0, 0);
    await f.whenStable();
    const toggle = el.querySelector<HTMLButtonElement>('button[aria-controls="menu-admin"]')!;
    expect(toggle.textContent).toContain('Administration · Paramètres');
    expect(el.querySelector('#menu-admin')!.classList).toContain('hidden');
    toggle.click();
    await f.whenStable();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(el.querySelector('#menu-admin')!.classList).not.toContain('hidden');
  });
});
