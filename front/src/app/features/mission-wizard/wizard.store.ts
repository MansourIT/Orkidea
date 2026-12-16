import { Injectable, computed, inject, signal } from '@angular/core';
import type { ContractDetail, ContractTemplateSummary, MissionDossierCreated, SignatureRequestInput } from '@shared/types';
import { Api, apiError } from '../../core/api';
import { defaultSignatureRequest, signatureRequestError } from '../contracts/signature-request-form';
import {
  CONTRACT_STEP,
  RECAP_STEP,
  STEPS,
  emptyWizard,
  draftTitle,
  firstInvalidStep,
  stepIndex,
  toDossierInput,
  validateStep,
  type ClientFields,
  type ConsultantFields,
  type MissionFields,
  type WizardContext,
  type WizardData,
} from './wizard.model';

type DraftState = 'aucun' | 'enregistrement' | 'enregistre' | 'erreur';
export type SignatureMode = 'email' | 'autre';
export type AccessWhen = 'maintenant' | 'signature';

/** Ce qui a été fait après la création (écran final). */
export interface WizardOutcome {
  contract: 'emis' | 'brouillon' | 'passe';
  signature: 'envoye' | 'autre' | 'passe' | null;
  /** invite : email envoyé ; programme : à la signature ; deja : le consultant se connecte déjà ; passe : à faire depuis le dossier. */
  access: 'invite' | 'programme' | 'deja' | 'passe';
}

/** État de l'assistant « Nouvelle mission », partagé par la page et ses étapes (fourni par la page). */
@Injectable()
export class WizardStore {
  private readonly api = inject(Api);

  readonly data = signal<WizardData>(emptyWizard());
  readonly ctx = signal<WizardContext>({ clients: [], consultants: [], takenEmails: [] });
  readonly step = signal(0);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly created = signal<MissionDossierCreated | null>(null);
  readonly draft = signal<DraftState>('aucun');
  /** Les erreurs d'une étape ne s'affichent qu'après une tentative de passer à la suivante. */
  readonly attempted = signal(false);

  // Suivi, après la création de la mission
  readonly templates = signal<ContractTemplateSummary[]>([]);
  readonly templateId = signal<string | null>(null);
  readonly contract = signal<ContractDetail | null>(null);
  readonly signatureMode = signal<SignatureMode>('email');
  readonly signatureRequest = signal<SignatureRequestInput>({ signerName: null, signerEmail: '', message: null });
  readonly signatureError = signal<string | null>(null);
  readonly accessWhen = signal<AccessWhen>('maintenant');
  readonly outcome = signal<WizardOutcome | null>(null);
  /** Étapes déjà franchies après la création (contrat, signature), reportées sur l'écran final. */
  private progress: Omit<WizardOutcome, 'access'> = { contract: 'passe', signature: null };

  /** Identifiant du brouillon (choisi ici, enregistré au premier « Continuer »). */
  private draftId: string = crypto.randomUUID();

  readonly steps = STEPS;
  readonly current = computed(() => STEPS[this.step()]);
  readonly errors = computed(() => validateStep(this.current().id, this.data(), this.ctx()));
  readonly shownErrors = computed(() => (this.attempted() ? this.errors() : {}));
  /** Une fois la mission créée, on ne revient plus sur la saisie ; avant, on ne saute pas une étape incomplète. */
  readonly minStep = computed(() => (this.created() ? CONTRACT_STEP : 0));
  readonly reachable = computed(() => (this.created() ? this.step() : Math.max(this.step(), firstInvalidStep(this.data(), this.ctx()))));
  readonly canGoBack = computed(() => this.step() > this.minStep() && this.current().phase === 'creation');
  /** Le brouillon actuel correspond-il au modèle choisi ? Sinon il faut (re)générer. */
  private readonly contractMatches = computed(() => !!this.contract() && this.contract()!.template.id === this.templateId());

  readonly primaryLabel = computed(() => {
    switch (this.current().id) {
      case 'recap':
        return 'Créer la mission';
      case 'contrat':
        return this.contractMatches() ? 'Émettre le contrat' : 'Générer le contrat';
      case 'signature':
        return this.signatureMode() === 'email' ? 'Envoyer au client' : 'Marquer envoyé';
      case 'acces':
        return this.consultantLastLogin() ? 'Terminer' : this.accessWhen() === 'maintenant' ? 'Envoyer l’invitation' : 'Programmer l’invitation';
      default:
        return 'Continuer';
    }
  });

  /** Dernière connexion du consultant existant choisi (aucune invitation nécessaire s'il se connecte déjà). */
  readonly consultantLastLogin = computed(() => {
    const d = this.data();
    return d.consultantMode === 'existant' ? (this.ctx().consultants.find((u) => u.id === d.consultantId)?.lastLoginAt ?? null) : null;
  });

  async init(draftId: string | null): Promise<void> {
    this.loading.set(true);
    try {
      const [clients, users, draft] = await Promise.all([
        this.api.clients(),
        this.api.users(),
        draftId ? this.api.missionDraft<Partial<WizardData>>(draftId) : Promise.resolve(null),
      ]);
      this.ctx.set({
        clients,
        consultants: users.filter((u) => u.role === 'consultant' && u.active),
        takenEmails: users.map((u) => u.email.toLowerCase()),
      });
      if (draft) {
        this.draftId = draft.id;
        this.data.set(mergeDraft(draft.data));
        this.step.set(Math.min(draft.step, firstInvalidStep(this.data(), this.ctx())));
        this.draft.set('enregistre');
      }
    } catch (err) {
      this.error.set(apiError(err).error);
    } finally {
      this.loading.set(false);
    }
  }

  // ------------------------------------------------------------ Saisie

  set<K extends keyof WizardData>(key: K, value: WizardData[K]): void {
    this.data.update((d) => ({ ...d, [key]: value }));
  }
  patchClient(p: Partial<ClientFields>): void {
    this.data.update((d) => ({ ...d, newClient: { ...d.newClient, ...p } }));
  }
  patchConsultant(p: Partial<ConsultantFields>): void {
    this.data.update((d) => ({ ...d, newConsultant: { ...d.newConsultant, ...p } }));
  }
  patchMission(p: Partial<MissionFields>): void {
    this.data.update((d) => ({ ...d, mission: { ...d.mission, ...p } }));
  }

  // ------------------------------------------------------------ Navigation

  /** Action principale de l'étape : continuer, créer la mission, générer / émettre le contrat, l'envoyer. */
  async next(): Promise<void> {
    if (this.busy()) return;
    switch (this.current().id) {
      case 'contrat':
        return this.run(() => this.contractNext());
      case 'signature':
        return this.run(() => this.signatureNext());
      case 'acces':
        return this.run(() => this.accessNext());
    }
    if (Object.keys(this.errors()).length) {
      this.attempted.set(true);
      return;
    }
    if (this.step() === RECAP_STEP) return this.run(() => this.createMission());
    this.goTo(this.step() + 1);
    void this.saveDraft();
  }

  /** « Passer » une étape facultative : elle reste à faire depuis le dossier de la mission. */
  skip(): void {
    switch (this.current().id) {
      case 'contrat':
        this.progress = { contract: this.contract() ? 'brouillon' : 'passe', signature: null };
        return this.toAccess();
      case 'signature':
        this.progress = { contract: 'emis', signature: 'passe' };
        return this.toAccess();
      case 'acces':
        return this.finish(this.consultantLastLogin() ? 'deja' : 'passe');
    }
  }

  back(): void {
    if (this.canGoBack()) this.goTo(this.step() - 1);
  }

  goTo(i: number): void {
    if (i < this.minStep() || i > this.reachable() || i >= STEPS.length) return;
    this.step.set(i);
    this.attempted.set(false);
    this.error.set(null);
  }

  /** Passage à l'étape suivante après une action réussie (sans les règles de navigation de la frise). */
  private advance(i: number): void {
    this.step.set(i);
    this.attempted.set(false);
  }

  /** Exécute une action réseau avec l'indicateur d'attente et l'affichage de l'erreur. */
  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await action();
    } catch (err) {
      const e = apiError(err);
      this.error.set(e.error + (e.details?.length ? ` (${e.details.join(' ; ')})` : ''));
    } finally {
      this.busy.set(false);
    }
  }

  // ------------------------------------------------------------ Brouillon et création

  async saveDraft(): Promise<void> {
    this.draft.set('enregistrement');
    try {
      await this.api.saveMissionDraft(this.draftId, { title: draftTitle(this.data(), this.ctx()), step: this.step(), data: this.data() });
      this.draft.set('enregistre');
    } catch {
      this.draft.set('erreur');
    }
  }

  private async createMission(): Promise<void> {
    const draftId = this.draft() === 'aucun' ? undefined : this.draftId;
    this.created.set(await this.api.createDossier(toDossierInput(this.data(), draftId)));
    this.draft.set('aucun'); // supprimé par l'API avec la création
    this.advance(CONTRACT_STEP);
    // Les modèles sont chargés après coup : un échec n'empêche pas de passer l'étape.
    try {
      const usable = (await this.api.templates()).filter((t) => t.published && !t.archived);
      this.templates.set(usable);
      if (usable.length === 1) this.templateId.set(usable[0].id);
    } catch (err) {
      this.error.set(apiError(err).error);
    }
  }

  // ------------------------------------------------------------ Contrat

  /** 1er clic : génère le brouillon du modèle choisi ; ensuite : l'émet s'il ne manque rien. */
  private async contractNext(): Promise<void> {
    const templateId = this.templateId();
    if (!templateId) return this.error.set(this.templates().length ? 'Choisissez un modèle.' : 'Aucun modèle publié : passez cette étape.');
    if (!this.contractMatches()) return this.generate(templateId);
    const c = this.contract()!;
    if (c.missing.length) return this.error.set('Complétez les informations manquantes, puis émettez le contrat.');
    const issued = await this.api.issueContract(c.id, c.updatedAt);
    this.contract.set(issued);
    this.signatureRequest.set(defaultSignatureRequest(issued));
    this.progress = { contract: 'emis', signature: null };
    this.advance(stepIndex('signature'));
  }

  /** Brouillon du modèle choisi ; un brouillon d'un autre modèle généré juste avant est annulé. */
  private async generate(templateId: string): Promise<void> {
    const previous = this.contract();
    if (previous?.status === 'BROUILLON') await this.api.cancelContract(previous.id, 'Autre modèle choisi dans l’assistant');
    const { id } = await this.api.createContract(this.created()!.missionId, templateId);
    this.contract.set(await this.api.contract(id));
  }

  /** Données du contrat relues après avoir complété une fiche. */
  async reloadContract(): Promise<void> {
    const c = this.contract();
    if (c) await this.run(async () => this.contract.set(await this.api.contract(c.id)));
  }

  // ------------------------------------------------------------ Signature

  private async signatureNext(): Promise<void> {
    const c = this.contract()!;
    if (this.signatureMode() === 'autre') {
      this.contract.set(await this.api.markContractSent(c.id));
      this.progress = { contract: 'emis', signature: 'autre' };
      return this.toAccess();
    }
    const invalid = signatureRequestError(this.signatureRequest());
    this.signatureError.set(invalid);
    if (invalid) return;
    this.contract.set(await this.api.sendContract(c.id, this.signatureRequest()));
    this.progress = { contract: 'emis', signature: 'envoye' };
    this.toAccess();
  }

  // ------------------------------------------------------------ Accès du consultant

  /** Étape « Accès » : à la signature par défaut si le contrat est parti chez le client, sinon tout de suite. */
  private toAccess(): void {
    this.accessWhen.set(this.contract()?.status === 'ENVOYE' ? 'signature' : 'maintenant');
    this.error.set(null);
    this.advance(stepIndex('acces'));
  }

  private async accessNext(): Promise<void> {
    if (this.consultantLastLogin()) return this.finish('deja');
    const when = this.accessWhen();
    await this.api.inviteConsultant(this.created()!.missionId, when);
    // Contrat déjà signé : l'API envoie l'invitation tout de suite, même programmée « à la signature ».
    this.finish(when === 'maintenant' || this.contract()?.status === 'SIGNE' ? 'invite' : 'programme');
  }

  private finish(access: WizardOutcome['access']): void {
    this.error.set(null);
    this.outcome.set({ ...this.progress, access });
  }

  /** Repart d'un assistant vide (après une création). */
  restart(): void {
    this.data.set(emptyWizard());
    this.created.set(null);
    this.contract.set(null);
    this.templateId.set(null);
    this.outcome.set(null);
    this.progress = { contract: 'passe', signature: null };
    this.accessWhen.set('maintenant');
    this.signatureMode.set('email');
    this.signatureError.set(null);
    this.draftId = crypto.randomUUID();
    this.draft.set('aucun');
    this.goTo(0);
  }
}

/** Brouillon enregistré par une version antérieure de l'écran : les champs manquants prennent leur valeur par défaut. */
export function mergeDraft(saved: Partial<WizardData> | null): WizardData {
  const base = emptyWizard();
  if (!saved || typeof saved !== 'object') return base;
  return {
    ...base,
    ...saved,
    newClient: { ...base.newClient, ...saved.newClient },
    newConsultant: { ...base.newConsultant, ...saved.newConsultant },
    mission: { ...base.mission, ...saved.mission },
  };
}
