import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideIcons } from '@ng-icons/core';
import { addMonths, monthOf, todayInParis } from '@shared/dates';
import type { CapacityView } from '@shared/plan-de-charge';
import { APP_ICONS } from '../../ui/icons';
import { ProjectCapacity } from './project-capacity';

const tick = () => new Promise((r) => setTimeout(r));
const m0 = monthOf(todayInParis());
const from = addMonths(m0, -1);
const VIEW: CapacityView = {
  months: [{ month: from, workingDays: 20 }, { month: m0, workingDays: 22 }],
  projects: [{ id: 'p1', name: 'Refonte' }, { id: 'p2', name: 'Data' }],
  consultants: [
    { id: 'u1', name: 'Jean Dupont', absences: { [m0]: 2 }, otherReal: {}, rows: [{ projectId: 'p1', project: 'Refonte', status: 'EN_COURS', planned: { [from]: 18, [m0]: 22 }, real: { [from]: 17 } }] },
    { id: 'u2', name: 'Léa Martin', absences: {}, otherReal: {}, rows: [] },
  ],
};

describe('Plan de charge', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), provideIcons(APP_ICONS)] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  async function render() {
    const f = TestBed.createComponent(ProjectCapacity);
    await f.whenStable();
    const req = http.expectOne((r) => r.url === '/api/admin/projects/capacity');
    expect(req.request.params.get('from')).toBe(from);
    expect(req.request.params.get('months')).toBe('6');
    req.flush(VIEW);
    await tick();
    await f.whenStable();
    return { f, el: f.nativeElement as HTMLElement };
  }
  const titles = (el: HTMLElement) => [...el.querySelectorAll('td div[title]')].map((d) => d.getAttribute('title')!);

  it('occupation par mois : capacité moins les absences, surcharge signalée, réel du mois passé', async () => {
    const { el } = await render();
    const t = titles(el);
    expect(t[0]).toContain('18 j prévus pour 20 j disponibles (plein), 17 j réels');
    expect(t[1]).toContain('22 j prévus pour 20 j disponibles (surchargé)');
    expect(t[2]).toContain('0 j prévus pour 20 j disponibles (disponible)');
    expect(el.querySelector('tfoot')!.textContent).toContain('18 / 40 j'); // 2 consultants × 20 j
    expect(el.querySelector('tfoot')!.textContent).toContain('22 / 42 j'); // 20 + 22 j, 2 j d'absence
  });

  it('saisie des jours prévus et affectation à un nouveau projet', async () => {
    const { f, el } = await render();
    el.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click();
    await f.whenStable();
    const input = el.querySelector<HTMLInputElement>(`input[aria-label^="Jours prévus : Jean Dupont, Refonte"]`)!;
    input.value = '15';
    input.dispatchEvent(new Event('change'));
    const req = http.expectOne({ method: 'PUT', url: '/api/admin/projects/capacity' });
    expect(req.request.body).toEqual({ projectId: 'p1', userId: 'u1', month: from, days: 15 });
    req.flush({ ok: true });
    await tick();
    await f.whenStable();
    expect(titles(el)[0]).toContain('15 j prévus');

    input.value = '0.3'; // un champ numérique n'accepte pas la virgule
    input.dispatchEvent(new Event('change'));
    await f.whenStable();
    expect(el.textContent).toContain('Jours invalides');
    http.expectNone({ method: 'PUT' });

    const select = el.querySelector<HTMLSelectElement>('#affecter-u1')!;
    expect([...select.options].map((o) => o.textContent)).toEqual(['+ Affecter à un projet…', 'Data']);
    select.value = 'p2';
    select.dispatchEvent(new Event('change'));
    await f.whenStable();
    expect(el.querySelector(`input[aria-label^="Jours prévus : Jean Dupont, Data"]`)).not.toBeNull();
  });
});
