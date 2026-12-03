import { z } from '../../core/router';

const Days = (max: number) => z.number().int().min(1).max(max);

export const ReminderSettingsSchema = z.object({
  enabled: z.boolean(),
  consultants: z.object({ monthEnd: z.boolean(), overdue: z.boolean(), rejected: z.boolean(), everyDays: Days(10), max: Days(10) }),
  validators: z.object({ enabled: z.boolean(), afterDays: Days(10), everyDays: Days(10), max: Days(10) }),
  invoices: z.object({ enabled: z.boolean(), afterDueDays: z.number().int().min(0).max(60), everyDays: Days(60), max: Days(10) }),
  copyAdmin: z.boolean(),
});
