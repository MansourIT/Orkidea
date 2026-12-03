import { expect, test } from '@playwright/test';
import { adminState } from './support';

test.use({ storageState: adminState });

test('arbitrage : demande notée, acceptation en projet, place dans la matrice', async ({ page }) => {
  await page.goto('/admin?onglet=arbitrage');
  await expect(page.getByRole('heading', { name: 'Arbitrage', level: 1 })).toBeVisible();

  await page.getByRole('button', { name: 'Nouvelle demande' }).click();
  const form = page.getByRole('form', { name: 'Nouvelle demande' });
  await form.getByLabel('Intitulé').fill('Portail fournisseurs');
  await form.getByLabel('Client').selectOption({ label: 'Client Beta' });
  await form.getByLabel('Budget estimé (€)').fill('30000');
  await form.getByLabel('Valeur').selectOption({ label: '5 – Très forte' });
  await form.getByLabel('Urgence').selectOption({ label: '4 – Forte' });
  await form.getByLabel('Risque').selectOption({ label: '2 – Faible' });
  await form.getByRole('button', { name: 'Enregistrer' }).click();

  const requests = page.getByRole('region', { name: /^Demandes de projets/ });
  const item = requests.getByRole('listitem').filter({ hasText: 'Portail fournisseurs' });
  await expect(item).toContainText('Nouvelle');
  await expect(page.getByRole('cell', { name: /^Valeur 5, risque 2 : 1 / })).toContainText('Portail fournisseurs');
  await page.screenshot({ path: process.env.SHOT_ARBITRAGE ?? 'test-results/arbitrage.png', fullPage: true });

  await item.getByRole('button', { name: 'Accepter…' }).click();
  const accept = item.getByRole('form', { name: 'Accepter la demande' });
  await accept.getByLabel('Début du projet').fill('2027-03-01');
  await accept.getByLabel('Fin prévue').fill('2027-09-30');
  await accept.getByRole('button', { name: 'Créer le projet' }).click();

  await page.waitForURL(/\/admin\/projets\//);
  await expect(page.getByRole('heading', { name: 'Portail fournisseurs' })).toBeVisible();
  await expect(page.getByLabel('Valeur')).toHaveValue('5');
  await expect(page.getByLabel('Risque')).toHaveValue('2');
  await expect(page.getByRole('row').filter({ hasText: 'Budget estimé' })).toContainText(/30\s000,00/);

  // Risque revu à la hausse : le projet passe dans la case « valeur 5, risque 4 ».
  await page.getByLabel('Risque').selectOption('4');
  await page.getByRole('navigation', { name: 'Menu d’administration' }).getByRole('link', { name: 'Arbitrage' }).click();
  await expect(page.getByRole('cell', { name: /^Valeur 5, risque 4 : 1 / })).toContainText('Portail fournisseurs');
  await expect(requests.getByRole('listitem').filter({ hasText: 'Portail fournisseurs' })).toContainText('Acceptée');
  const history = page.getByRole('region', { name: 'Historique des arbitrages' });
  await expect(history.getByRole('listitem').first()).toContainText('Acceptée, projet créé : Portail fournisseurs');
  await expect(history).toContainText('Demande créée : Portail fournisseurs');

  // Synthèse pour le comité : le projet et la décision y figurent, PDF téléchargeable.
  await page.getByRole('navigation', { name: 'Menu d’administration' }).getByRole('link', { name: 'Synthèse comité' }).click();
  await expect(page.getByRole('heading', { name: 'Synthèse comité', level: 1 })).toBeVisible();
  await expect(page.getByRole('region', { name: /^Projets en cours/ })).toContainText('Portail fournisseurs');
  await expect(page.getByRole('region', { name: /^Décisions des 30 derniers jours/ })).toContainText('Acceptée, projet créé : Portail fournisseurs');
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Télécharger le PDF' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^synthese-portefeuille-\d{4}-\d{2}-\d{2}\.pdf$/);
  if (process.env.SAVE_PDF) await file.saveAs(process.env.SAVE_PDF);
});
