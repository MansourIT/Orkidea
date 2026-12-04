import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideIcons } from '@ng-icons/core';
import { DEFAULT_ACCOUNTING_SETTINGS, type AccountingPreview } from '@shared/comptabilite';
import { APP_ICONS } from '../../ui/icons';
import { AdminAccounting } from './admin-accounting';

const tick = () => new Promise((r) => setTimeout(r));
const PREVIEW: AccountingPreview = {
  from: '2026-11-01', to: '2026-11-30', fileName: '123456789FEC20261130.txt', lines: 12,
  journals: [
    { code: 'VT', label: 'Ventes', entries: 2, debit: 1_800_00, credit: 1_800_00 },
    { code: 'NDF', label: 'Notes de frais', entries: 1, debit: 120_00, credit: 120_00 },
  ],
  warnings: ['1 note de frais sans justificatif.'],
};

describe('Export comptable', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-03T10:00:00Z'));
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideIcons(APP_ICONS)] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });

  async function render(preview = PREVIEW) {
    const f = TestBed.createComponent(AdminAccounting);
    await f.whenStable();
    http.expectOne('/api/admin/accounting/settings').flush(DEFAULT_ACCOUNTING_SETTINGS);
    await tick();
    http.expectOne((r) => r.url === '/api/admin/accounting/preview' && r.params.get('from') === '2026-11-01' && r.params.get('to') === '2026-11-30').flush(preview);
    await tick();
    await f.whenStable();
    return { f, el: f.nativeElement as HTMLElement };
  }
  const button = (el: HTMLElement, text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(text))!;

  it('mois précédent par défaut : synthèse par journal, points à vérifier, lien de téléchargement', async () => {
    const { el } = await render();
    expect(el.textContent).toContain('Ventes');
    expect(el.textContent).toMatch(/1\s?800,00/);
    expect(el.querySelector('[aria-label="Points à vérifier"]')?.textContent).toContain('1 note de frais sans justificatif.');
    const link = el.querySelector<HTMLAnchorElement>('a[download]')!;
    expect(link.getAttribute('href')).toBe('/api/admin/accounting/export?from=2026-11-01&to=2026-11-30');
    expect(link.textContent).toContain('123456789FEC20261130.txt');
    expect(button(el, 'Mois précédent').getAttribute('aria-pressed')).toBe('true');
  });

  it('période vide : pas de téléchargement ; trimestre précédent', async () => {
    const { f, el } = await render({ ...PREVIEW, journals: [], lines: 0, warnings: [] });
    expect(el.textContent).toContain('Aucune écriture sur cette période.');
    expect(el.querySelector('a[download]')).toBeNull();
    button(el, 'Trimestre précédent').click();
    await tick();
    http.expectOne((r) => r.url === '/api/admin/accounting/preview' && r.params.get('from') === '2026-07-01' && r.params.get('to') === '2026-09-30').flush(PREVIEW);
    await tick();
    await f.whenStable();
    expect(el.querySelector('a[download]')).not.toBeNull();
  });

  it('plan comptable : modification enregistrée, erreurs du serveur affichées', async () => {
    const { f, el } = await render();
    const sales = el.querySelector<HTMLInputElement>('#cpt-a-sales')!;
    sales.value = '706100';
    sales.dispatchEvent(new Event('change'));
    const journal = el.querySelector<HTMLInputElement>('#cpt-j-sales')!;
    journal.value = 've';
    journal.dispatchEvent(new Event('change'));
    const done = f.componentInstance.save();
    const put = http.expectOne({ method: 'PUT', url: '/api/admin/accounting/settings' });
    expect(put.request.body).toMatchObject({ journals: { sales: 'VE' }, accounts: { sales: '706100' } });
    put.flush(put.request.body);
    await tick();
    http.expectOne((r) => r.url === '/api/admin/accounting/preview').flush(PREVIEW);
    await done;
    await f.whenStable();
    expect(el.textContent).toContain('Plan comptable enregistré.');

    const again = f.componentInstance.save();
    http.expectOne({ method: 'PUT', url: '/api/admin/accounting/settings' }).flush({ error: 'Données invalides', details: ['Compte : 3 à 10 chiffres'] }, { status: 400, statusText: 'Bad Request' });
    await again;
    await f.whenStable();
    expect(el.querySelector('[role=alert]')?.textContent).toContain('Compte : 3 à 10 chiffres');
  });
});
