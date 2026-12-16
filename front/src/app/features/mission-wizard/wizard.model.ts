import type { AdminUser, Client, ClientInput, MissionDossierInput } from '@shared/types';

/**
 * Assistant « Nouvelle mission » : état de l'écran, étapes et règles de saisie.
 * Fonctions pures, sans Angular : c'est ici qu'on ajoute une étape (contrat, signature, accès aux lots suivants).
 */

export type ChoiceMode = 'existant' | 'nouveau';

/** Champs saisis tels quels (texte), convertis à l'envoi. */
export interface ClientFields {
  name: string;
  siret: string;
  address: string;
  postalCode: string;
  city: string;
  representativeName: string;
  representativeRole: string;
  contractEmail: string;
  vatNumber: string;
}

export interface ConsultantFields {
  name: string;
  email: string;
  qualification: string;
}

export interface MissionFields {
  label: string;
  purpose: string;
  startDate: string;
  hasEndDate: boolean;
  endDate: string;
  tjm: string;
  location: string;
  paymentTermsDays: string;
  purchaseOrder: string;
  clientValidation: boolean;
  validatorName: string;
  validatorEmail: string;
}

/** État complet, enregistré tel quel dans le brouillon. */
export interface WizardData {
  clientMode: ChoiceMode;
  clientId: string | null;
  newClient: ClientFields;
  consultantMode: ChoiceMode;
  consultantId: string | null;
  newConsultant: ConsultantFields;
  mission: MissionFields;
}

export type StepId = 'client' | 'consultant' | 'mission' | 'recap' | 'contrat' | 'signature' | 'acces';

/**
 * « creation » : saisie, rien n'est créé avant le récapitulatif (brouillon enregistré à chaque étape).
 * « suivi » : après la création de la mission ; chaque action est immédiate et l'étape peut être passée.
 */
export type StepPhase = 'creation' | 'suivi';

export interface StepDef {
  id: StepId;
  phase: StepPhase;
  /** Libellé court (frise des étapes). */
  label: string;
  /** Question posée en tête d'écran. */
  question: string;
  hint?: string;
  /** Étape facultative : « Passer » la laisse à faire plus tard. */
  optional?: boolean;
}

export const STEPS: readonly StepDef[] = [
  { id: 'client', phase: 'creation', label: 'Client', question: 'Pour quel client ?', hint: 'Choisissez un client existant ou créez-le depuis son nom ou son SIRET.' },
  { id: 'consultant', phase: 'creation', label: 'Consultant', question: 'Qui réalise la mission ?', hint: 'Le consultant porté qui interviendra chez le client.' },
  { id: 'mission', phase: 'creation', label: 'Mission', question: 'Parlons de la mission', hint: 'Ces informations alimentent le contrat, le CRA et la facture.' },
  { id: 'recap', phase: 'creation', label: 'Récapitulatif', question: 'Tout est correct ?', hint: 'La mission, et si besoin le client et le consultant, sont créés en une seule fois.' },
  {
    id: 'contrat',
    phase: 'suivi',
    label: 'Contrat',
    question: 'Quel modèle de contrat ?',
    hint: 'Le contrat commercial est généré depuis la mission. Complétez ce qui manque, puis émettez-le : il est alors numéroté et figé.',
    optional: true,
  },
  {
    id: 'signature',
    phase: 'suivi',
    label: 'Signature',
    question: 'Comment faire signer le contrat ?',
    hint: 'Le contrat est signé par le client puis par Orkidea. Le salarié porté ne le signe pas.',
    optional: true,
  },
  {
    id: 'acces',
    phase: 'suivi',
    label: 'Accès',
    question: 'Quand le consultant reçoit-il son accès ?',
    hint: 'Il saisira son CRA dès sa première connexion, sans mot de passe.',
    optional: true,
  },
];

export const stepIndex = (id: StepId) => STEPS.findIndex((s) => s.id === id);
export const RECAP_STEP = stepIndex('recap');
export const CONTRACT_STEP = stepIndex('contrat');

export function emptyWizard(): WizardData {
  return {
    clientMode: 'existant',
    clientId: null,
    newClient: { name: '', siret: '', address: '', postalCode: '', city: '', representativeName: '', representativeRole: '', contractEmail: '', vatNumber: '' },
    consultantMode: 'existant',
    consultantId: null,
    newConsultant: { name: '', email: '', qualification: '' },
    mission: {
      label: '',
      purpose: '',
      startDate: '',
      hasEndDate: true,
      endDate: '',
      tjm: '',
      location: '',
      paymentTermsDays: '30',
      purchaseOrder: '',
      clientValidation: false,
      validatorName: '',
      validatorEmail: '',
    },
  };
}

/** Données de référence nécessaires aux contrôles et au récapitulatif. */
export interface WizardContext {
  clients: Client[];
  consultants: AdminUser[];
  /** Emails déjà utilisés par un compte (consultant ou administrateur). */
  takenEmails: string[];
}

/** Erreurs d'une étape, par champ ; une étape est valide quand l'objet est vide. */
export type StepErrors = Partial<Record<string, string>>;

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function validateStep(step: StepId, d: WizardData, ctx: WizardContext): StepErrors {
  const e: StepErrors = {};
  switch (step) {
    case 'client':
      if (d.clientMode === 'existant') {
        if (!d.clientId || !ctx.clients.some((c) => c.id === d.clientId)) e['clientId'] = 'Choisissez un client.';
      } else {
        const c = d.newClient;
        if (!c.name.trim()) e['name'] = 'La raison sociale est obligatoire.';
        if (c.siret.trim() && !/^\d{14}$/.test(c.siret.trim())) e['siret'] = 'SIRET : 14 chiffres, sans espace.';
        if (c.contractEmail.trim() && !EMAIL.test(c.contractEmail.trim())) e['contractEmail'] = 'Email invalide.';
        if (c.vatNumber.trim() && !/^[A-Za-z]{2}[0-9A-Za-z]{2,13}$/.test(c.vatNumber.trim())) e['vatNumber'] = 'Format attendu : FR + 11 caractères.';
      }
      break;
    case 'consultant':
      if (d.consultantMode === 'existant') {
        if (!d.consultantId || !ctx.consultants.some((u) => u.id === d.consultantId)) e['consultantId'] = 'Choisissez un consultant.';
      } else {
        const c = d.newConsultant;
        const email = c.email.trim().toLowerCase();
        if (!c.name.trim()) e['name'] = 'Le nom est obligatoire.';
        if (!EMAIL.test(email)) e['email'] = 'Email invalide.';
        else if (ctx.takenEmails.includes(email)) e['email'] = 'Un compte existe déjà avec cet email : choisissez-le dans « Consultant existant ».';
      }
      break;
    case 'mission': {
      const m = d.mission;
      if (!m.label.trim()) e['label'] = 'L’intitulé est obligatoire.';
      if (!DATE.test(m.startDate)) e['startDate'] = 'Date de début obligatoire.';
      if (m.hasEndDate) {
        if (!DATE.test(m.endDate)) e['endDate'] = 'Date de fin obligatoire, ou cochez « Sans date de fin ».';
        else if (DATE.test(m.startDate) && m.endDate < m.startDate) e['endDate'] = 'La fin doit être après le début.';
      }
      const tjm = toNumber(m.tjm);
      if (m.tjm.trim() && (tjm === null || tjm < 0)) e['tjm'] = 'Montant invalide.';
      const days = toNumber(m.paymentTermsDays);
      if (m.paymentTermsDays.trim() && (days === null || !Number.isInteger(days) || days < 0 || days > 60)) e['paymentTermsDays'] = 'Entre 0 et 60 jours.';
      if (m.clientValidation) {
        if (!m.validatorName.trim()) e['validatorName'] = 'Nom du valideur obligatoire.';
        if (!EMAIL.test(m.validatorEmail.trim())) e['validatorEmail'] = 'Email du valideur invalide.';
      }
      break;
    }
    case 'recap':
    case 'contrat':
    case 'signature':
    case 'acces':
      // Étapes de suivi : leurs conditions dépendent du contrat, contrôlées par le store.
      break;
  }
  return e;
}

/** Première étape incomplète (pour la reprise d'un brouillon ou la création). */
export function firstInvalidStep(d: WizardData, ctx: WizardContext): number {
  const i = STEPS.findIndex((s) => s.phase === 'creation' && Object.keys(validateStep(s.id, d, ctx)).length > 0);
  return i === -1 ? RECAP_STEP : i;
}

/** « 1 234,5 » ou « 1234.5 » → 1234.5 ; vide ou invalide → null. */
export function toNumber(s: string): number | null {
  const t = s.replace(/\s/g, '').replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

const orNull = (s: string) => s.trim() || null;

function clientInput(c: ClientFields): ClientInput {
  return {
    name: c.name.trim(),
    siret: orNull(c.siret),
    address: orNull(c.address),
    postalCode: orNull(c.postalCode),
    city: orNull(c.city),
    representativeName: orNull(c.representativeName),
    representativeRole: orNull(c.representativeRole),
    contractEmail: orNull(c.contractEmail),
    vatNumber: orNull(c.vatNumber)?.toUpperCase() ?? null,
    invoiceEmail: null,
  };
}

/** Corps envoyé à l'API, à partir d'un état valide. */
export function toDossierInput(d: WizardData, draftId?: string): MissionDossierInput {
  const m = d.mission;
  return {
    client: d.clientMode === 'existant' ? { id: d.clientId! } : { create: clientInput(d.newClient) },
    consultant:
      d.consultantMode === 'existant'
        ? { id: d.consultantId! }
        : { create: { name: d.newConsultant.name.trim(), email: d.newConsultant.email.trim().toLowerCase(), qualification: orNull(d.newConsultant.qualification) } },
    mission: {
      label: m.label.trim(),
      startDate: m.startDate,
      endDate: m.hasEndDate ? m.endDate : null,
      tjm: toNumber(m.tjm),
      purpose: orNull(m.purpose),
      location: orNull(m.location),
      paymentTermsDays: toNumber(m.paymentTermsDays),
      purchaseOrder: orNull(m.purchaseOrder),
      clientValidation: m.clientValidation,
      validatorName: m.clientValidation ? orNull(m.validatorName) : null,
      validatorEmail: m.clientValidation ? orNull(m.validatorEmail) : null,
    },
    ...(draftId ? { draftId } : {}),
  };
}

/** Nom du client et du consultant choisis ou saisis (récapitulatif, titre du brouillon). */
export function clientName(d: WizardData, ctx: WizardContext): string {
  return d.clientMode === 'existant' ? (ctx.clients.find((c) => c.id === d.clientId)?.name ?? '') : d.newClient.name.trim();
}
export function consultantName(d: WizardData, ctx: WizardContext): string {
  return d.consultantMode === 'existant' ? (ctx.consultants.find((u) => u.id === d.consultantId)?.name ?? '') : d.newConsultant.name.trim();
}

export function draftTitle(d: WizardData, ctx: WizardContext): string {
  const parts = [clientName(d, ctx), d.mission.label.trim(), consultantName(d, ctx)].filter(Boolean);
  return parts.length ? parts.join(' · ').slice(0, 160) : 'Nouvelle mission';
}
