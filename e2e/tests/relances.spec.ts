import { expect, test } from '@playwright/test';
import { adminState } from './support';

test.use({ storageState: adminState });

test('relances : désactivées par défaut, activation et cadence enregistrées, aperçu et journal', async ({ page }) => {
  await page.goto('/admin');
  await page.getByRole('navigation', { name: 'Menu d’administration' }).getByRole('link', { name: 'Relances' }).click();
  await expect(page.getByRole('heading', { name: 'Relances', level: 1 })).toBeVisible();
  await expect(page.getByText('Relances automatiques désactivées')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Envoyer maintenant' })).toBeDisabled();

  await page.getByRole('switch', { name: 'Activer les relances automatiques' }).click();
  await page.getByLabel('Relances au plus').fill('4');
  await page.getByLabel('Relances au plus').dispatchEvent('change');
  await page.getByRole('button', { name: 'Enregistrer les réglages' }).click();
  await expect(page.getByText('les relances partiront au prochain passage')).toBeVisible();

  await page.reload();
  await expect(page.getByText('Relances automatiques activées')).toBeVisible();
  await expect(page.getByLabel('Relances au plus')).toHaveValue('4');
  await expect(page.getByRole('region', { name: /^Prévues aujourd’hui/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Journal des relances envoyées' })).toBeVisible();
  await page.screenshot({ path: process.env.SHOT_RELANCES ?? 'test-results/relances.png', fullPage: true });

  // Désactivées à nouveau pour ne pas influencer les autres scénarios.
  await page.getByRole('switch', { name: 'Activer les relances automatiques' }).click();
  await page.getByRole('button', { name: 'Enregistrer les réglages' }).click();
  await expect(page.getByText('Les relances restent désactivées.')).toBeVisible();
});
