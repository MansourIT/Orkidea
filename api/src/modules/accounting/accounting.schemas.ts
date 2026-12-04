import { z } from '../../core/router';

const Account = z.string().trim().regex(/^\d{3,10}[A-Z0-9]*$/, 'Compte : 3 à 10 chiffres');
const Journal = z.string().trim().regex(/^[A-Z0-9]{1,6}$/, 'Code journal : 1 à 6 lettres ou chiffres en majuscules');

export const AccountingSettingsSchema = z.object({
  journals: z.object({ sales: Journal, bank: Journal, expenses: Journal }),
  accounts: z.object({
    clients: Account,
    sales: Account,
    rebilled: Account,
    vatCollected: Account,
    bank: Account,
    vatDeductible: Account,
    consultants: Account,
    expenses: z.object({ TRANSPORT: Account, KILOMETRES: Account, REPAS: Account, HEBERGEMENT: Account, AUTRE: Account }),
  }),
});
