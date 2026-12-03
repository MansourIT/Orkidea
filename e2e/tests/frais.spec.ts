import { expect, test } from '@playwright/test';
import { consultantState, monthFromNow } from './support';

test.use({ storageState: consultantState });

// PNG 1×1 : justificatif minimal.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test('notes de frais : ajout refacturable, justificatif photo, modification et suppression', async ({ page }) => {
  // Mois dédié pour ne pas interférer avec les autres scénarios.
  const month = monthFromNow(-4);
  await page.goto(`/saisie/${month}`);
  const panel = page.getByRole('region', { name: 'Notes de frais' });
  await expect(panel.getByText('Aucune dépense ce mois-ci.')).toBeVisible();

  await panel.getByRole('button', { name: 'Ajouter une dépense' }).click();
  const form = panel.getByRole('form', { name: 'Nouvelle dépense' });
  await form.getByLabel('Date').fill(`${month}-10`);
  await form.getByLabel('Description').fill('Train Paris–Lyon');
  await form.getByLabel('Montant TTC (€)').fill('120,00');
  await form.getByLabel('dont TVA (€)').fill('20');
  await form.getByLabel('Mission').selectOption({ label: 'Projet Alpha' });
  await form.getByLabel('Refacturer au client').check();
  await form.getByRole('button', { name: 'Enregistrer' }).click();

  const item = panel.getByRole('listitem').filter({ hasText: 'Train Paris–Lyon' });
  await expect(item).toContainText('Projet Alpha · refacturée');
  await expect(item).toContainText('Justificatif manquant');
  await expect(panel).toContainText('1 justificatif manquant');

  await item.locator('input[type=file]').setInputFiles({ name: 'billet.png', mimeType: 'image/png', buffer: PNG });
  const link = item.getByRole('link', { name: 'Justificatif' });
  await expect(link).toBeVisible();
  await expect(panel).not.toContainText('justificatif manquant');
  const res = await page.request.get((await link.getAttribute('href'))!);
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toBe('image/png');

  await item.getByRole('button', { name: 'Modifier Train Paris–Lyon' }).click();
  const edit = panel.getByRole('form', { name: 'Modifier la dépense' });
  await expect(edit.getByLabel('Montant TTC (€)')).toHaveValue('120');
  await edit.getByLabel('Montant TTC (€)').fill('132,50');
  await edit.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(panel).toContainText(/Total TTC\s*132,50/);
  await page.screenshot({ path: process.env.SHOT_FRAIS ?? 'test-results/frais.png', fullPage: true });

  await item.getByRole('button', { name: 'Supprimer Train Paris–Lyon' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Supprimer' }).click();
  await expect(panel.getByText('Aucune dépense ce mois-ci.')).toBeVisible();
});
