import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideIcons } from '@ng-icons/core';
import type { AdminUser, Client, ContractDetail } from '@shared/types';
import { APP_ICONS } from '../../ui/icons';
import { MissionWizardPage } from './mission-wizard-page';
import { emptyWizard, firstInvalidStep, toDossierInput, validateStep, type WizardContext, type WizardData } from './wizard.model';
import { mergeDraft } from './wizard.store';

const tick = () => new Promise((r) => setTimeout(r));

const CLIENTS = [
  { id: 'c1', name: 'Client Alpha', siret: '12345678900011', address: '1 rue A', postalCode: '75001', city: 'Paris', representativeName: 'Sophie B', representativeRole: 'DG', contractEmail: null, vatNumber: null, invoiceEmail: null },
  { id: 'c2', name: 'Client Beta', siret: null, address: null, postalCode: null, city: null, representativeName: null, representativeRole: null, contractEmail: null, vatNumber: null, invoiceEmail: null },
] satisfies Client[];
const USERS = [
  { id: 'u-jd', name: 'Jean Dupont', email: 'jean.dupont@example.com', role: 'consultant', active: true, qualification: 'Développeur .NET' },
  { id: 'u-old', name: 'Ancien Consultant', email: 'old@example.com', role: 'consultant', active: false, qualification: null },
  { id: 'u-admin', name: 'Admin', email: 'contact@orkidea.fr', role: 'admin', active: true, qualification: null },
] satisfies AdminUser[];
const CTX: WizardContext = { clients: CLIENTS, consultants: [USERS[0]], takenEmails: USERS.map((u) => u.email) };

function contract(p: Partial<ContractDetail>): ContractDetail {
  return {
    id: 'k1', number: null, status: 'BROUILLON', mission: { id: 'm9', label: 'Factory' }, client: 'Client Alpha', consultant: 'Jean Dupont',
    template: { id: 't1', name: 'Contrat de portage', version: 3 }, createdAt: '', issuedAt: null, sentAt: null, signedOn: null, updatedAt: '2026-12-01T10:00:00Z',
    body: '# Contrat\n\nEntre {{client.raison_sociale}} et {{societe.raison_sociale}}.', templateBody: '',
    data: {
      'client.raison_sociale': 'Client Alpha', 'client.representant.nom': 'Sophie B', 'client.email_contrats': 'contrats@alpha.fr',
      'societe.raison_sociale': 'Orkidea', 'societe.representant.nom': 'Camille Bernard',
    },
    missing: [], pdfSha256: null, signedPdfSha256: null, cancelReason: null, events: [], signature: null, parties: { clientId: 'c1', consultantId: 'u-jd' },
    ...p,
  };
}

function filled(): WizardData {
  const d = emptyWizard();
  d.clientId = 'c1';
  d.consultantId = 'u-jd';
  d.mission = { ...d.mission, label: 'Factory', startDate: '2026-12-01', endDate: '2027-03-31', tjm: '650', purpose: 'Dév', location: 'Paris' };
  return d;
}

describe('Assistant « Nouvelle mission » : règles', () => {
  it('chaque étape bloque tant que la saisie est incomplète', () => {
    const d = emptyWizard();
    expect(validateStep('client', d, CTX)).toEqual({ clientId: 'Choisissez un client.' });
    expect(validateStep('consultant', d, CTX)).toEqual({ consultantId: 'Choisissez un consultant.' });
    expect(Object.keys(validateStep('mission', d, CTX))).toEqual(['label', 'startDate', 'endDate']);
    expect(firstInvalidStep(d, CTX)).toBe(0);
    expect(firstInvalidStep(filled(), CTX)).toBe(3);
  });

  it('nouveau client et nouveau consultant : formats et email déjà pris', () => {
    const d = emptyWizard();
    d.clientMode = 'nouveau';
    d.newClient = { ...d.newClient, name: 'Delta', siret: '123', contractEmail: 'x' };
    expect(validateStep('client', d, CTX)).toEqual({ siret: 'SIRET : 14 chiffres, sans espace.', contractEmail: 'Email invalide.' });
    d.consultantMode = 'nouveau';
    d.newConsultant = { name: 'Inès', email: 'Jean.Dupont@example.com', qualification: '' };
    expect(validateStep('consultant', d, CTX)['email']).toMatch(/Un compte existe déjà/);
  });

  it('mission : fin avant début, TJM, délai de paiement, valideur', () => {
    const d = filled();
    d.mission = { ...d.mission, endDate: '2026-11-01', tjm: 'abc', paymentTermsDays: '90', clientValidation: true };
    expect(validateStep('mission', d, CTX)).toEqual({
      endDate: 'La fin doit être après le début.',
      tjm: 'Montant invalide.',
      paymentTermsDays: 'Entre 0 et 60 jours.',
      validatorName: 'Nom du valideur obligatoire.',
      validatorEmail: 'Email du valideur invalide.',
    });
    d.mission = { ...d.mission, hasEndDate: false, tjm: '650,5', paymentTermsDays: '45', validatorName: 'C. Martin', validatorEmail: 'c@client.fr' };
    expect(validateStep('mission', d, CTX)).toEqual({});
  });

  it('corps envoyé à l’API : textes convertis, champs vides à null, client et consultant à créer', () => {
    const d = filled();
    d.clientMode = 'nouveau';
    d.newClient = { ...d.newClient, name: ' Delta ', siret: '90211455600018', vatNumber: 'fr12902114556' };
    d.consultantMode = 'nouveau';
    d.newConsultant = { name: 'Inès Moreau', email: 'Ines@Example.com ', qualification: '' };
    d.mission = { ...d.mission, hasEndDate: false, tjm: '1 250,5', purchaseOrder: ' ' };
    expect(toDossierInput(d, 'draft-1')).toEqual({
      client: { create: { name: 'Delta', siret: '90211455600018', address: null, postalCode: null, city: null, representativeName: null, representativeRole: null, contractEmail: null, vatNumber: 'FR12902114556', invoiceEmail: null } },
      consultant: { create: { name: 'Inès Moreau', email: 'ines@example.com', qualification: null } },
      mission: {
        label: 'Factory', startDate: '2026-12-01', endDate: null, tjm: 1250.5, purpose: 'Dév', location: 'Paris', paymentTermsDays: 30, purchaseOrder: null,
        clientValidation: false, validatorName: null, validatorEmail: null,
      },
      draftId: 'draft-1',
    });
  });

  it('brouillon d’une version antérieure : champs manquants complétés', () => {
    const d = mergeDraft({ clientId: 'c1', mission: { label: 'Ancien' } as WizardData['mission'] });
    expect(d.clientId).toBe('c1');
    expect(d.mission.label).toBe('Ancien');
    expect(d.mission.paymentTermsDays).toBe('30');
    expect(d.newClient.vatNumber).toBe('');
  });
});

describe('Assistant « Nouvelle mission » : parcours', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), provideIcons(APP_ICONS)] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  const button = (el: HTMLElement, text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(text))!;
  const type = (el: HTMLElement, id: string, value: string) => {
    const input = el.querySelector<HTMLInputElement | HTMLTextAreaElement>(`#${id}`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };

  it('client et consultant existants, mission, création ; brouillon enregistré à chaque étape', async () => {
    const f = TestBed.createComponent(MissionWizardPage);
    f.detectChanges();
    http.expectOne('/api/admin/clients').flush(CLIENTS);
    http.expectOne('/api/admin/users').flush(USERS);
    await tick();
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    const h1 = () => el.querySelector('h1')!.textContent!.trim();

    // Étape 1 : on ne passe pas sans choisir.
    expect(h1()).toBe('Pour quel client ?');
    expect(el.textContent).toContain('Fiche à compléter'); // Client Beta : SIRET, adresse… manquants
    button(el, 'Continuer').click();
    await f.whenStable();
    expect(el.textContent).toContain('Choisissez un client.');
    button(el, 'Client Alpha').click();
    button(el, 'Continuer').click();
    await f.whenStable();
    const d1 = http.expectOne((r) => r.method === 'PUT' && r.url.startsWith('/api/admin/mission-workflow/drafts/'));
    expect(d1.request.body).toMatchObject({ title: 'Client Alpha', step: 1 });
    d1.flush({});

    // Étape 2 : seuls les consultants actifs sont proposés.
    expect(h1()).toBe('Qui réalise la mission ?');
    expect(el.textContent).toContain('Jean Dupont');
    expect(el.textContent).not.toContain('Ancien Consultant');
    button(el, 'Jean Dupont').click();
    button(el, 'Continuer').click();
    await f.whenStable();
    http.expectOne((r) => r.method === 'PUT').flush({});

    // Étape 3 : la mission.
    expect(h1()).toBe('Parlons de la mission');
    type(el, 'wz-m-label', 'Factory .NET');
    type(el, 'wz-m-start', '2026-12-01');
    type(el, 'wz-m-end', '2027-03-31');
    type(el, 'wz-m-tjm', '650');
    await f.whenStable();
    expect(el.textContent).toContain('six cent cinquante euros');
    button(el, 'Continuer').click();
    await f.whenStable();
    http.expectOne((r) => r.method === 'PUT').flush({});

    // Étape 4 : récapitulatif, puis création.
    expect(h1()).toBe('Tout est correct ?');
    expect(el.textContent).toContain('Client Alpha');
    expect(el.textContent).toContain('650 € HT / jour');
    expect(el.textContent).toContain('il faudra compléter : l’objet, le lieu');
    button(el, 'Créer la mission').click();
    const req = http.expectOne({ method: 'POST', url: '/api/admin/mission-workflow/dossiers' });
    expect(req.request.body).toMatchObject({
      client: { id: 'c1' },
      consultant: { id: 'u-jd' },
      mission: { label: 'Factory .NET', startDate: '2026-12-01', endDate: '2027-03-31', tjm: 650, paymentTermsDays: 30, clientValidation: false },
    });
    expect(req.request.body.draftId).toBeTruthy();
    req.flush({ missionId: 'm9', clientId: 'c1', consultantId: 'u-jd' });
    await tick();
    http.expectOne('/api/admin/contract-templates').flush([]);
    await tick();
    await f.whenStable();

    // Mission créée : on passe au contrat, sans retour possible sur la saisie.
    expect(h1()).toBe('Quel modèle de contrat ?');
    expect(el.textContent).toContain('Aucun modèle de contrat publié');
    expect(button(el, 'Retour').classList).toContain('invisible');
    button(el, 'Passer cette étape').click();
    await f.whenStable();

    // Accès : sans contrat envoyé, invitation immédiate proposée par défaut.
    expect(h1()).toBe('Quand le consultant reçoit-il son accès ?');
    expect(el.textContent).toContain('Email envoyé à jean.dupont@example.com');
    button(el, 'Envoyer l’invitation').click();
    const invite = http.expectOne({ method: 'POST', url: '/api/admin/mission-workflow/missions/m9/invite' });
    expect(invite.request.body).toEqual({ when: 'maintenant' });
    invite.flush({});
    await tick();
    await f.whenStable();
    expect(h1()).toBe('La mission est lancée');
    expect(el.textContent).toContain('Contrat à générer depuis l’onglet Contrats');
    expect(el.textContent).toContain('Invitation envoyée au consultant.');
    expect([...el.querySelectorAll('a')].find((a) => a.textContent!.includes('Ouvrir le dossier de mission'))!.getAttribute('href')).toBe('/admin/missions/m9');
  });

  it('contrat : génération, informations complétées sur place, émission, envoi au signataire du client', async () => {
    const f = TestBed.createComponent(MissionWizardPage);
    f.componentRef.setInput('brouillon', 'd1');
    f.detectChanges();
    http.expectOne('/api/admin/clients').flush(CLIENTS);
    http.expectOne('/api/admin/users').flush(USERS);
    http.expectOne('/api/admin/mission-workflow/drafts/d1').flush({ id: 'd1', title: 'x', step: 3, data: filled(), updatedAt: '2026-11-30T10:00:00Z' });
    await tick();
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    const h1 = () => el.querySelector('h1')!.textContent!.trim();
    const settle = async () => {
      await tick();
      await f.whenStable();
    };

    button(el, 'Créer la mission').click();
    http.expectOne({ method: 'POST', url: '/api/admin/mission-workflow/dossiers' }).flush({ missionId: 'm9', clientId: 'c1', consultantId: 'u-jd' });
    await tick();
    http.expectOne('/api/admin/contract-templates').flush([
      { id: 't1', name: 'Contrat de portage', description: null, archived: false, published: { version: 3, publishedAt: '' }, draft: null, createdAt: '', contractsCount: 0 },
      { id: 't-old', name: 'Archivé', description: null, archived: true, published: { version: 1, publishedAt: '' }, draft: null, createdAt: '', contractsCount: 0 },
    ]);
    await settle();
    expect(el.textContent).not.toContain('Archivé'); // seuls les modèles publiés et actifs
    expect(button(el, 'Générer le contrat')).toBeTruthy(); // seul modèle : déjà sélectionné

    // Génération : brouillon avec deux informations manquantes.
    button(el, 'Générer le contrat').click();
    http.expectOne({ method: 'POST', url: '/api/admin/contracts' }).flush({ id: 'k1' });
    await tick();
    http.expectOne('/api/admin/contracts/k1').flush(contract({ missing: ['client.siret', 'societe.siret'] }));
    await settle();
    expect(el.textContent).toContain('2 informations à compléter');
    expect(el.textContent).toContain('Compléter dans Paramètres');
    type(el, 'fix-client-siret', '12345678900011');
    button(el, 'Enregistrer').click();
    const patch = http.expectOne({ method: 'PATCH', url: '/api/admin/clients/c1' });
    expect(patch.request.body).toEqual({ siret: '12345678900011' });
    patch.flush({});
    await tick();
    http.expectOne('/api/admin/contracts/k1').flush(contract({ missing: [] }));
    await settle();
    expect(el.textContent).toContain('Prêt à émettre');

    // Émission puis envoi : le destinataire proposé vient de la fiche client.
    button(el, 'Émettre le contrat').click();
    const issue = http.expectOne({ method: 'POST', url: '/api/admin/contracts/k1/issue' });
    expect(issue.request.body).toEqual({ baseUpdatedAt: '2026-12-01T10:00:00Z' });
    issue.flush(contract({ status: 'EMIS', number: 'CS-2026-014' }));
    await settle();
    expect(h1()).toBe('Comment faire signer le contrat ?');
    expect(el.textContent).toContain('Signataires : Sophie B pour Client Alpha, puis Camille Bernard pour Orkidea');
    expect(el.querySelector<HTMLInputElement>('#wz-sig-email')!.value).toBe('contrats@alpha.fr');
    type(el, 'wz-sig-message', 'Bonne réception');
    button(el, 'Envoyer au client').click();
    const send = http.expectOne({ method: 'POST', url: '/api/admin/contracts/k1/send' });
    expect(send.request.body).toEqual({ signerName: 'Sophie B', signerEmail: 'contrats@alpha.fr', message: 'Bonne réception' });
    send.flush(contract({ status: 'ENVOYE', number: 'CS-2026-014', signature: { signerName: 'Sophie B', signerEmail: 'contrats@alpha.fr', status: 'EN_ATTENTE', sentAt: '', expiresAt: '', openedAt: null } }));
    await settle();

    // Contrat parti chez le client : invitation « à la signature » proposée par défaut.
    expect(h1()).toBe('Quand le consultant reçoit-il son accès ?');
    button(el, 'Programmer l’invitation').click();
    const invite = http.expectOne({ method: 'POST', url: '/api/admin/mission-workflow/missions/m9/invite' });
    expect(invite.request.body).toEqual({ when: 'signature' });
    invite.flush({});
    await settle();
    expect(h1()).toBe('La mission est lancée');
    expect(el.textContent).toContain('Contrat CS-2026-014 émis.');
    expect(el.textContent).toContain('Envoyé pour signature à contrats@alpha.fr');
    expect(el.textContent).toContain('Invitation du consultant programmée');
  });

  it('accès : consultant qui se connecte déjà, aucune invitation', async () => {
    const f = TestBed.createComponent(MissionWizardPage);
    f.componentRef.setInput('brouillon', 'd1');
    f.detectChanges();
    http.expectOne('/api/admin/clients').flush(CLIENTS);
    http.expectOne('/api/admin/users').flush(USERS.map((u) => (u.id === 'u-jd' ? { ...u, lastLoginAt: '2026-11-20T08:00:00Z' } : u)));
    http.expectOne('/api/admin/mission-workflow/drafts/d1').flush({ id: 'd1', title: 'x', step: 3, data: filled(), updatedAt: '2026-11-30T10:00:00Z' });
    await tick();
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    button(el, 'Créer la mission').click();
    http.expectOne({ method: 'POST', url: '/api/admin/mission-workflow/dossiers' }).flush({ missionId: 'm9', clientId: 'c1', consultantId: 'u-jd' });
    await tick();
    http.expectOne('/api/admin/contract-templates').flush([]);
    await tick();
    await f.whenStable();
    button(el, 'Passer cette étape').click();
    await f.whenStable();
    expect(el.textContent).toContain('Jean Dupont se connecte déjà (dernière connexion le 20/11/2026)');
    button(el, 'Terminer').click();
    await tick();
    await f.whenStable();
    expect(el.querySelector('h1')!.textContent).toContain('La mission est lancée');
    expect(el.textContent).toContain('Le consultant a déjà accès à son CRA.');
  });

  it('reprise d’un brouillon à la première étape incomplète ; refus de l’API affiché', async () => {
    const f = TestBed.createComponent(MissionWizardPage);
    f.componentRef.setInput('brouillon', 'd1');
    f.detectChanges();
    const d = filled();
    d.mission.label = '';
    http.expectOne('/api/admin/clients').flush(CLIENTS);
    http.expectOne('/api/admin/users').flush(USERS);
    http.expectOne('/api/admin/mission-workflow/drafts/d1').flush({ id: 'd1', title: 'x', step: 3, data: d, updatedAt: '2026-11-30T10:00:00Z' });
    await tick();
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    // Enregistré à l'étape 4, mais l'intitulé manque : reprise à l'étape 3.
    expect(el.querySelector('h1')!.textContent).toContain('Parlons de la mission');
    type(el, 'wz-m-label', 'Factory');
    button(el, 'Continuer').click();
    await f.whenStable();
    expect(http.expectOne('/api/admin/mission-workflow/drafts/d1').request.method).toBe('PUT');

    button(el, 'Créer la mission').click();
    http
      .expectOne({ method: 'POST', url: '/api/admin/mission-workflow/dossiers' })
      .flush({ error: 'Client introuvable' }, { status: 400, statusText: 'Bad Request' });
    await tick();
    await f.whenStable();
    expect(el.textContent).toContain('Client introuvable');
    expect(el.querySelector('h1')!.textContent).toContain('Tout est correct ?');
  });
});
