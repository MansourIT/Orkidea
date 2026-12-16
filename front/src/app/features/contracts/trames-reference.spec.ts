import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideIcons } from '@ng-icons/core';
import { parseTemplate } from '@shared/contrats';
import { APP_ICONS } from '../../ui/icons';
import { NewTemplateDialog } from './new-template-dialog';
import { REFERENCE_TEMPLATES } from './reference-templates';

const tick = () => new Promise((r) => setTimeout(r));

describe('Trames de référence', () => {
  it('embarquées depuis assets/contrat/model et valides pour le moteur', () => {
    expect(REFERENCE_TEMPLATES.map((r) => r.id)).toEqual(['portage-orkidea', 'sous-traitance-dsi-altarea']);
    for (const r of REFERENCE_TEMPLATES) {
      expect(r.body).toMatch(/^# Contrat/m);
      expect(r.body).not.toContain('\r');
      expect(parseTemplate(r.body).issues).toEqual([]);
    }
  });

  it('proposées par défaut à la création d’un modèle ; le nom suit la trame choisie', async () => {
    const close = vi.fn();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideIcons(APP_ICONS), { provide: DIALOG_DATA, useValue: {} }, { provide: DialogRef, useValue: { close } }],
    });
    const http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(NewTemplateDialog);
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    const name = el.querySelector<HTMLInputElement>('#tpl-name')!;
    expect(name.value).toBe('Contrat de portage salarial Orkidea');
    expect(el.textContent).toContain('Contrat de sous-traitance DSI (modèle client Altarea)');

    const altarea = [...el.querySelectorAll<HTMLInputElement>('input[name="tpl-reference"]')][1];
    altarea.click();
    await f.whenStable();
    expect(name.value).toBe('Contrat de sous-traitance DSI (modèle client Altarea)');

    [...el.querySelectorAll('button')].find((b) => b.textContent!.includes('Créer et ouvrir'))!.click();
    const req = http.expectOne({ method: 'POST', url: '/api/admin/contract-templates' });
    expect(req.request.body).toEqual({ name: 'Contrat de sous-traitance DSI (modèle client Altarea)', body: REFERENCE_TEMPLATES[1].body });
    req.flush({ id: 'tpl1' });
    await tick();
    expect(close).toHaveBeenCalledWith('tpl1');
    http.verify();
  });
});
