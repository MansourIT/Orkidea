import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideIcons } from '@ng-icons/core';
import type { ContractDetail } from '@shared/types';
import { APP_ICONS } from '../../ui/icons';
import { fieldsToFix, fixPayloads, missingCompanyVars, unfixableVars } from './missing-fields';
import { SendContractDialog } from './send-contract-dialog';
import { signatureStatusText } from './signature-request-form';
import { VariablePalette } from './variable-palette';

const tick = () => new Promise((r) => setTimeout(r));

const CONTRACT: ContractDetail = {
  id: 'k1', number: 'CS-2026-014', status: 'ENVOYE', mission: { id: 'm1', label: 'Factory' }, client: 'Client Alpha', consultant: 'Jean Dupont',
  template: { id: 't1', name: 'Portage', version: 1 }, createdAt: '', issuedAt: '2026-11-27T10:00:00Z', sentAt: null, signedOn: null, updatedAt: '',
  body: '', templateBody: '', data: { 'client.representant.nom': 'Sophie B', 'client.email_contrats': 'contrats@alpha.fr' },
  missing: [], pdfSha256: null, signedPdfSha256: null, cancelReason: null, events: [], parties: { clientId: 'c1', consultantId: 'u-jd' },
  signature: { signerName: 'Claire Martin', signerEmail: 'achats@alpha.fr', status: 'EN_ATTENTE', sentAt: '2026-11-27T10:00:00Z', expiresAt: '', openedAt: null },
};

describe('Informations manquantes du contrat', () => {
  it('variables → champs à compléter, par fiche ; Orkidea à part', () => {
    const missing = ['client.adresse', 'mission.tjm', 'mission.tjm_lettres', 'societe.siret', 'contrat.numero'];
    expect(fieldsToFix(missing).map((f) => `${f.target}.${f.field}`)).toEqual(['client.address', 'client.postalCode', 'client.city', 'mission.tjm']);
    expect(missingCompanyVars(missing)).toEqual(['societe.siret']);
    expect(unfixableVars(missing)).toEqual(['contrat.numero']);
  });

  it('saisie → corps des modifications : champs vides ignorés, nombres à la française', () => {
    const fields = fieldsToFix(['client.siret', 'client.adresse', 'mission.tjm', 'mission.delai_paiement']);
    expect(fixPayloads(fields, { 'client.siret': ' 12345678900011 ', 'client.city': 'Paris', 'mission.tjm': '650,5', 'mission.paymentTermsDays': '' })).toEqual({
      payloads: { client: { siret: '12345678900011', city: 'Paris' }, mission: { tjm: 650.5 } },
      error: null,
    });
    expect(fixPayloads(fields, { 'mission.tjm': 'beaucoup' }).error).toBe('TJM (€ HT) : nombre invalide.');
  });
});

describe('Envoi pour signature', () => {
  it('suivi lisible de la dernière demande', () => {
    expect(signatureStatusText(CONTRACT.signature!)).toBe('Envoyé à Claire Martin (achats@alpha.fr) le 27/11/2026 · pas encore ouvert par le client');
  });

  it('relance : même destinataire que le dernier envoi, email contrôlé', async () => {
    const close = vi.fn();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideIcons(APP_ICONS), { provide: DIALOG_DATA, useValue: { contract: CONTRACT } }, { provide: DialogRef, useValue: { close } }],
    });
    const http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(SendContractDialog);
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('h2')!.textContent).toContain('Relancer le client');
    const email = el.querySelector<HTMLInputElement>('#envoi-email')!;
    expect(email.value).toBe('achats@alpha.fr');

    email.value = 'pas-un-email';
    email.dispatchEvent(new Event('input'));
    [...el.querySelectorAll('button')].find((b) => b.textContent!.includes('Relancer'))!.click();
    await f.whenStable();
    expect(el.textContent).toContain('Indiquez l’email du signataire du client.');
    http.expectNone('/api/admin/contracts/k1/send');

    email.value = 'achats@alpha.fr';
    email.dispatchEvent(new Event('input'));
    [...el.querySelectorAll('button')].find((b) => b.textContent!.includes('Relancer'))!.click();
    const req = http.expectOne({ method: 'POST', url: '/api/admin/contracts/k1/send' });
    expect(req.request.body).toEqual({ signerName: 'Claire Martin', signerEmail: 'achats@alpha.fr', message: null });
    req.flush(CONTRACT);
    await tick();
    expect(close).toHaveBeenCalledWith(CONTRACT);
    http.verify();
  });
});

describe('Colonne des variables', () => {
  it('« manquant » en rouge seulement pour ce qui bloque l’émission ; les autres vides restent discrets', async () => {
    const f = TestBed.createComponent(VariablePalette);
    f.componentRef.setInput('data', { 'mission.objet': null, 'client.email_contrats': null, 'mission.lieu': 'Paris' });
    f.componentRef.setInput('used', new Set(['mission.objet', 'client.email_contrats']));
    f.componentRef.setInput('missing', ['mission.objet']);
    await f.whenStable();
    const row = (key: string) => [...(f.nativeElement as HTMLElement).querySelectorAll('button')].find((b) => b.textContent!.includes(key))!;
    expect(row('mission.objet').textContent).toContain('manquant');
    expect(row('mission.objet').querySelector('.text-red-600')).toBeTruthy();
    // Utilisée mais dans un paragraphe conditionnel masqué : vide, sans bloquer.
    expect(row('client.email_contrats').textContent).toContain('vide');
    expect(row('client.email_contrats').querySelector('.text-red-600')).toBeNull();
    expect(row('mission.lieu').textContent).toContain('Paris');
  });
});
