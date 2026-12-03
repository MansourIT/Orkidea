import { expect, test } from '@playwright/test';
import { addMonths } from '../../shared/dates';
import { adminState, monthFromNow } from './support';

test.use({ storageState: adminState });

/** Le parcours (parcours.spec) a laissé un CRA validé puis clôturé : 4 j sur la mission Alpha au TJM de 550 €. */
test('projet : budget, réel automatique depuis les CRA, dépense, alertes, portefeuille', async ({ page }) => {
  const start = `${monthFromNow(-1)}-01`;
  const end = `${addMonths(monthFromNow(-1), 6)}-28`;

  await page.goto('/admin?onglet=projets');
  await expect(page.getByRole('heading', { name: 'Portefeuille', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Nouveau projet' }).click();
  const form = page.getByRole('form', { name: 'Nouveau projet' });
  await form.getByLabel('Nom du projet').fill('Refonte Alpha');
  await form.getByLabel('Client').selectOption({ label: 'Client Alpha' });
  await form.getByLabel('Début').fill(start);
  await form.getByLabel('Fin prévue').fill(end);
  await form.getByRole('button', { name: 'Créer' }).click();
  await page.waitForURL(/\/admin\/projets\//);
  await expect(page.getByRole('heading', { name: 'Refonte Alpha' })).toBeVisible();

  // Ligne « Prestations internes » puis mission rattachée : le réel vient du CRA, sans saisie.
  const newLine = page.getByRole('form', { name: 'Nouvelle ligne budgétaire' });
  await newLine.getByLabel('Libellé').fill('Prestations internes');
  await newLine.getByLabel('Budget (€)').fill('1500');
  await newLine.getByRole('button', { name: 'Ajouter la ligne' }).click();
  await page.getByRole('checkbox', { name: /Projet Alpha/ }).check();
  await page.getByRole('button', { name: 'Enregistrer les missions' }).click();
  const internal = page.getByRole('row').filter({ hasText: 'Prestations internes' }).first();
  await expect(internal).toContainText(/2\s200,00/);
  await internal.getByRole('button', { name: 'Prestations internes', exact: true }).click();
  await expect(page.getByRole('row').filter({ hasText: 'Jean Dupont · Projet Alpha' })).toContainText('4 j × 550 €');

  // Dépense sur une ligne « Licences ».
  await newLine.getByLabel('Catégorie').selectOption({ label: 'Licences et cloud' });
  await newLine.getByLabel('Libellé').fill('Cloud');
  await newLine.getByLabel('Budget (€)').fill('500');
  await newLine.getByRole('button', { name: 'Ajouter la ligne' }).click();
  const cost = page.getByRole('form', { name: 'Nouvelle dépense' });
  await cost.getByLabel('Libellé').fill('Abonnement');
  await cost.getByLabel('Montant (€)').fill('120');
  await cost.getByRole('button', { name: 'Ajouter la dépense' }).click();
  await expect(page.getByRole('row').filter({ hasText: /^Total/ })).toContainText(/2\s320,00/);

  // 2 320 € consommés pour un budget de 2 000 € et 0 % d'avancement : dérive et dépassement.
  await expect(page.getByRole('alert').filter({ hasText: 'du budget consommé pour 0 % d’avancement' })).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: /^.*Atterrissage/ })).toBeVisible();
  await page.getByRole('button', { name: 'Nuageux' }).click();
  await expect(page.getByRole('button', { name: 'Nuageux' })).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('navigation', { name: 'Fil d’Ariane' }).getByRole('link', { name: 'Portefeuille' }).click();
  const row = page.getByRole('row').filter({ hasText: 'Refonte Alpha' });
  await expect(row).toContainText('Nuageux');
  await expect(row).toContainText(/2\s320 € \/ 2\s000 €/);
  await expect(page.getByText('Refonte Alpha', { exact: true }).first()).toBeVisible();
  await page.screenshot({ path: process.env.SHOT ?? 'test-results/portefeuille.png' });

  // Jalon puis feuille de route : la barre se décale d'une semaine au clavier.
  await row.getByRole('link', { name: 'Refonte Alpha' }).click();
  const milestone = page.getByRole('form', { name: 'Nouveau jalon' });
  await milestone.getByLabel('Libellé').fill('Mise en production');
  await milestone.getByRole('button', { name: 'Ajouter le jalon' }).click();
  await expect(page.getByRole('checkbox', { name: 'Jalon atteint : Mise en production' })).toBeVisible();

  await page.getByRole('navigation', { name: 'Menu d’administration' }).getByRole('link', { name: 'Feuille de route' }).click();
  await expect(page.getByRole('heading', { name: 'Feuille de route', level: 1 })).toBeVisible();
  const bar = page.getByRole('button', { name: /^Refonte Alpha, du / });
  await expect(bar).toHaveAttribute('aria-label', new RegExp(`du 01/${start.slice(5, 7)}/${start.slice(0, 4)}`));
  await bar.focus();
  await page.keyboard.press('ArrowRight');
  await expect(bar).toHaveAttribute('aria-label', new RegExp(`du 08/${start.slice(5, 7)}/${start.slice(0, 4)}`));
  await expect(page.locator('[title^="Mise en production"]')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('region', { name: 'Projet sélectionné' })).toContainText('Mise en production');
  await page.screenshot({ path: process.env.SHOT_ROADMAP ?? 'test-results/feuille-de-route.png' });

  // À la souris : glisser la barre la décale, puis tirer son bord droit l'allonge, enchaînés.
  const drag = async (fromX: number, dx: number) => {
    const b = (await bar.boundingBox())!;
    await page.mouse.move(fromX, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(fromX + dx, b.y + b.height / 2, { steps: 8 });
    await page.mouse.up();
  };
  const label = async () => (await bar.getAttribute('aria-label'))!;
  const atStart = await label();
  const b = (await bar.boundingBox())!;
  await drag(b.x + 40, 100);
  await expect(bar).not.toHaveAttribute('aria-label', atStart);
  const moved = await label();
  const b2 = (await bar.boundingBox())!;
  await drag(b2.x + b2.width - 3, 80);
  await expect(bar).not.toHaveAttribute('aria-label', moved);
  const resized = await label();
  expect(resized.split(' au ')[0]).toBe(moved.split(' au ')[0]); // même début

  // Enregistré côté serveur.
  await page.reload();
  await expect(page.getByRole('button', { name: /^Refonte Alpha, du / })).toHaveAttribute('aria-label', resized);

  // Plan de charge : Jean Dupont apparaît déjà sur le projet (réel de son CRA) ; 30 j prévus le mois suivant = surcharge.
  await page.getByRole('navigation', { name: 'Menu d’administration' }).getByRole('link', { name: 'Plan de charge' }).click();
  await expect(page.getByRole('heading', { name: 'Plan de charge', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Jean Dupont' }).click();
  await expect(page.getByLabel('Affecter Jean Dupont à un projet').getByRole('option', { name: 'Refonte Alpha' })).toHaveCount(0);
  // Colonnes : mois précédent, mois courant, mois suivant…
  const cell = page.getByLabel(/^Jours prévus : Jean Dupont, Refonte Alpha, /).nth(2);
  await cell.fill('30');
  await cell.press('Tab');
  await expect(page.locator('td div[title*="30 j prévus"]')).toHaveAttribute('title', /surchargé/);
  // Le mois du CRA clôturé montre le réel des CRA (4 j sur Alpha + une demi-journée hors projet).
  await expect(page.locator('td div[title^="Jean Dupont"]').first()).toHaveAttribute('title', /, 4,5 j réels$/);
  await page.screenshot({ path: process.env.SHOT_CAPACITY ?? 'test-results/plan-de-charge.png' });
  await page.reload();
  await expect(page.locator('td div[title*="30 j prévus"]')).toBeVisible();
});
