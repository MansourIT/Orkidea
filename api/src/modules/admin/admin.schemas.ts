import { EmailSchema, DateSchema, z } from '../../core/router';
import { DayPolicySchema, HolidayCodeSchema, HolidayRegionSchema } from '../settings/settings.schemas';

/** Schémas partagés par le back-office et l'assistant « Nouvelle mission ». */

export const ColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Couleur invalide (attendu #RRGGBB)');
export const LabelSchema = z.string().trim().min(1).max(120);

/** Texte facultatif : vide → null. */
export const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v === undefined ? undefined : v || null));

export const QualificationSchema = optText(120);
export const RoleSchema = z.enum(['consultant', 'admin']);

/** Création d'un utilisateur (consultant par défaut). */
export const UserCreateSchema = z.object({ email: EmailSchema, name: LabelSchema, role: RoleSchema.optional(), qualification: QualificationSchema });

const SiretSchema = z.string().regex(/^\d{14}$/, 'SIRET invalide (14 chiffres)');

export const ClientFields = {
  siret: SiretSchema.nullable().optional(),
  address: optText(200),
  postalCode: optText(10),
  city: optText(80),
  representativeName: optText(120),
  representativeRole: optText(80),
  contractEmail: EmailSchema.nullable().optional(),
  vatNumber: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}[0-9A-Z]{2,13}$/, 'N° de TVA invalide (ex. FR12345678901)')
    .nullable()
    .optional(),
  invoiceEmail: EmailSchema.nullable().optional(),
};
export const ClientCreateSchema = z.object({ name: LabelSchema, ...ClientFields });
export type ClientCreate = z.infer<typeof ClientCreateSchema>;

export const MissionFields = {
  label: LabelSchema,
  startDate: DateSchema,
  endDate: DateSchema.nullable().optional(),
  tjm: z.number().min(0).max(100_000).nullable().optional(),
  clientValidation: z.boolean().optional(),
  validatorName: z.string().trim().max(120).nullable().optional(),
  validatorEmail: EmailSchema.nullable().optional(),
  onCall: z.boolean().optional(),
  weekendPolicy: DayPolicySchema.nullable().optional(),
  holidayPolicy: DayPolicySchema.nullable().optional(),
  workedHolidays: z.array(HolidayCodeSchema).max(13).nullable().optional(),
  holidayRegion: HolidayRegionSchema.nullable().optional(),
  purpose: optText(2000),
  location: optText(200),
  terms: optText(2000),
  paymentTermsDays: z.number().int().min(0).max(60, 'Délai de paiement : 60 jours au plus').nullable().optional(),
  purchaseOrder: optText(80),
  onCallDailyRate: z.number().min(0).max(100_000).nullable().optional(),
  onCallHourlyRate: z.number().min(0).max(10_000).nullable().optional(),
  onCallNightPct: z.number().min(0).max(300).nullable().optional(),
  onCallWeekendPct: z.number().min(0).max(300).nullable().optional(),
};
export const ActivityLabelsSchema = z.array(z.string().trim().min(1).max(60)).max(20);

/** Mission sans ses rattachements (consultant, client). */
export const MissionBodySchema = z.object({ ...MissionFields, color: ColorSchema.optional(), activities: ActivityLabelsSchema.optional() });
export type MissionBody = z.infer<typeof MissionBodySchema>;
