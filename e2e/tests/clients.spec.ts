import { expect, test } from '@playwright/test';
import { adminState } from './support';

test.use({ storageState: adminState });

/** Réponse de GET /api/admin/companies : le service public n'est pas joignable depuis les tests. */
const EDF = {
  siren: '552081317', siret: '55208131766522', name: 'ELECTRICITE DE FRANCE', address: '22-30 AVENUE DE WAGRAM', postalCode: '75008', city: 'PARIS',
  vatNumber: 'FR03552081317', nafCode: '35.11Z', active: true, isHeadOffice: true, creationDate: '1955-01-01',
  representative: { name: 'Jean-Pierre de la Fontaine', role: 'Président-directeur général' },
};

test('nouveau client pré-rempli depuis les registres publics', async ({ page }) => {
  const queries: string[] = [];
  await page.route('**/api/admin/companies?*', async (route) => {
    queries.push(new URL(route.request().url()).searchParams.get('q') ?? '');
    await route.fulfill({ json: [EDF] });
  });
  await page.goto('/admin?onglet=clients');
  await page.getByRole('button', { name: 'Nouveau client' }).click();
  const drawer = page.getByRole('dialog', { name: 'Nouveau client' }).last();
  await drawer.getByLabel('Rechercher l’entreprise').fill('552 081 317');
  await drawer.getByRole('button', { name: /ELECTRICITE DE FRANCE/ }).click();
  expect(queries.at(-1)).toBe('552081317');

  await expect(drawer.getByLabel('Raison sociale')).toHaveValue('ELECTRICITE DE FRANCE');
  await expect(drawer.getByLabel('SIRET')).toHaveValue('55208131766522');
  await expect(drawer.getByLabel('N° de TVA intracommunautaire')).toHaveValue('FR03552081317');
  await expect(drawer.getByLabel('Représentant légal')).toHaveValue('Jean-Pierre de la Fontaine');
  await expect(drawer).toContainText('Fiche complétée avec ELECTRICITE DE FRANCE');
  await page.screenshot({ path: process.env.SHOT ?? 'test-results/client-registres.png' });

  await drawer.getByRole('button', { name: 'Créer le client' }).click();
  await expect(page.getByText('ELECTRICITE DE FRANCE').first()).toBeVisible();
});
