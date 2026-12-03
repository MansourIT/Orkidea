import { DEFAULT_REMINDER_SETTINGS, type ReminderSettings } from '../../../../shared/relances';
import { nowIso } from '../../core/clock';
import { ReminderSettingsSchema } from './reminders.schemas';

/** Réglages des relances (clé « relances »), complétés par les valeurs par défaut. */
export async function loadReminderSettings(db: D1Database): Promise<ReminderSettings> {
  const row = await db.prepare(`SELECT value FROM settings WHERE key = 'relances'`).first<{ value: string }>();
  if (!row) return DEFAULT_REMINDER_SETTINGS;
  try {
    const raw = JSON.parse(row.value) as Partial<ReminderSettings>;
    const merged = {
      ...DEFAULT_REMINDER_SETTINGS,
      ...raw,
      consultants: { ...DEFAULT_REMINDER_SETTINGS.consultants, ...raw.consultants },
      validators: { ...DEFAULT_REMINDER_SETTINGS.validators, ...raw.validators },
      invoices: { ...DEFAULT_REMINDER_SETTINGS.invoices, ...raw.invoices },
    };
    const parsed = ReminderSettingsSchema.safeParse(merged);
    return parsed.success ? parsed.data : DEFAULT_REMINDER_SETTINGS;
  } catch {
    return DEFAULT_REMINDER_SETTINGS;
  }
}

export async function saveReminderSettings(db: D1Database, s: ReminderSettings, userId: string): Promise<void> {
  await db
    .prepare(
      `INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('relances', ?1, ?2, ?3)
       ON CONFLICT (key) DO UPDATE SET value = ?1, updated_at = ?2, updated_by = ?3`,
    )
    .bind(JSON.stringify(s), nowIso(), userId)
    .run();
}
