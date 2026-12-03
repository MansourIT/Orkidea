import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideIcons } from '@ng-icons/core';
import { DEFAULT_REMINDER_SETTINGS, type ReminderPreview } from '@shared/relances';
import { Confirm } from '../../ui/confirm-dialog';
import { APP_ICONS } from '../../ui/icons';
import { AdminReminders } from './admin-reminders';

const tick = () => new Promise((r) => setTimeout(r));
const PREVIEW: ReminderPreview = {
  today: '2026-12-03', workingDay: true, enabled: false,
  planned: [{ series: 'retard:u-jd:2026-11', rank: 1, max: 3, kind: 'CRA_EN_RETARD', to: 'jean.dupont@example.com', label: 'Jean Dupont · novembre 2026', refId: null }],
  warnings: ['Facture FA-2026-0002 (Client Beta) échue sans email de facturation : renseignez-le sur la fiche client.'],
};

describe('Relances', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideIcons(APP_ICONS)] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  async function render() {
    const f = TestBed.createComponent(AdminReminders);
    await f.whenStable();
    http.expectOne('/api/admin/reminders/settings').flush(DEFAULT_REMINDER_SETTINGS);
    http.expectOne('/api/admin/reminders/preview').flush(PREVIEW);
    http.expectOne((r) => r.url === '/api/admin/reminders/history').flush([]);
    await tick();
    await f.whenStable();
    return { f, el: f.nativeElement as HTMLElement };
  }
  const button = (el: HTMLElement, text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(text))!;

  it('désactivées par défaut : aperçu visible, envoi impossible', async () => {
    const { el } = await render();
    expect(el.textContent).toContain('Relances automatiques désactivées');
    expect(el.textContent).toContain('Jean Dupont · novembre 2026');
    expect(el.textContent).toContain('relance 1/3');
    expect(el.textContent).toContain('échue sans email de facturation');
    expect(el.textContent).toContain('Aperçu seulement');
    expect(button(el, 'Envoyer maintenant').disabled).toBe(true);
  });

  it('activation et cadence : enregistrement, puis envoi immédiat confirmé', async () => {
    const { f, el } = await render();
    el.querySelector<HTMLButtonElement>('button[aria-label="Activer les relances automatiques"]')!.click();
    const max = el.querySelector<HTMLInputElement>('#rc-max')!;
    max.value = '5';
    max.dispatchEvent(new Event('change'));
    await f.whenStable();
    expect(button(el, 'Envoyer maintenant').disabled).toBe(true); // réglages non enregistrés
    button(el, 'Enregistrer les réglages').click();
    const put = http.expectOne({ method: 'PUT', url: '/api/admin/reminders/settings' });
    expect(put.request.body).toMatchObject({ enabled: true, consultants: { max: 5, everyDays: 2 } });
    put.flush(put.request.body);
    await tick();
    http.expectOne('/api/admin/reminders/preview').flush({ ...PREVIEW, enabled: true });
    http.expectOne((r) => r.url === '/api/admin/reminders/history').flush([]);
    await tick();
    await f.whenStable();
    expect(el.textContent).toContain('les relances partiront au prochain passage');

    vi.spyOn(TestBed.inject(Confirm), 'ask').mockResolvedValue(true);
    const done = f.componentInstance.runNow();
    await tick();
    http.expectOne({ method: 'POST', url: '/api/admin/reminders/run' }).flush({ sent: [PREVIEW.planned[0]], failed: [], skipped: null });
    await tick();
    http.expectOne('/api/admin/reminders/preview').flush({ ...PREVIEW, enabled: true, planned: [] });
    http.expectOne((r) => r.url === '/api/admin/reminders/history').flush([{ ...PREVIEW.planned[0], sentAt: '2026-12-03T08:13:00.000Z' }]);
    await done;
    await f.whenStable();
    expect(el.textContent).toContain('1 relance envoyée.');
    expect(el.textContent).toContain('03/12/2026 09:13'); // heure de Paris
  });
});
