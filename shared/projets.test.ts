import { describe, expect, it } from 'vitest';
import { budgetCurve, budgetLines, consumedPct, monthsBetween, projectAlerts, totals, type BudgetLine, type InternalRealRow, type ProjectCost } from './projets';

const LINES: BudgetLine[] = [
  { id: 'int', category: 'INTERNE', label: 'Prestations internes', budget: 110_000_00, committed: 110_000_00, remaining: 58_000_00 },
  { id: 'st', category: 'SOUS_TRAITANCE', label: 'Expert data', budget: 25_000_00, committed: 18_000_00, remaining: 9_000_00 },
  { id: 'lic', category: 'LICENCES', label: 'Cloud', budget: 12_000_00, committed: 12_000_00, remaining: null },
];
const INTERNAL: InternalRealRow[] = [
  { missionId: 'm1', mission: 'Data', consultant: 'Thomas Moreau', month: '2026-10', days: 46, tjm: 550 },
  { missionId: 'm1', mission: 'Data', consultant: 'Thomas Moreau', month: '2026-11', days: 46, tjm: 550 },
  { missionId: 'm2', mission: 'Data bis', consultant: 'Karim Haddad', month: '2026-11', days: 58, tjm: 550 },
];
const COSTS: ProjectCost[] = [
  { id: 'c1', lineId: 'st', date: '2026-11-15', label: 'Facture expert', reference: 'F-114', amount: 9_000_00 },
  { id: 'c2', lineId: 'lic', date: '2026-11-01', label: 'Abonnement', reference: null, amount: 5_500_00 },
];

describe('budget d’un projet', () => {
  it('réel interne depuis les CRA (jours × TJM) et réel des dépenses, atterrissage = réel + reste à faire', () => {
    const v = budgetLines(LINES, INTERNAL, COSTS);
    const int = v.find((l) => l.id === 'int')!;
    expect(int.real).toBe(82_500_00); // 150 j × 550 €
    expect(int.landing).toBe(140_500_00);
    expect(int.sources.map((s) => [s.label, s.basis, s.amount])).toEqual([
      ['Thomas Moreau · Data', '92 j × 550 €', 50_600_00],
      ['Karim Haddad · Data bis', '58 j × 550 €', 31_900_00],
    ]);
    const lic = v.find((l) => l.id === 'lic')!;
    expect(lic.real).toBe(5_500_00);
    expect(lic.landing).toBe(12_000_00); // reste à faire par défaut = budget − réel
    const t = totals(v);
    expect(t).toEqual({ budget: 147_000_00, committed: 140_000_00, real: 97_000_00, remaining: 73_500_00, landing: 170_500_00 });
    expect(consumedPct(t)).toBe(66);
  });

  it('réel interne sans ligne « Prestations internes » : ligne hors budget ajoutée', () => {
    const v = budgetLines(LINES.slice(1), INTERNAL.slice(0, 1), []);
    expect(v[0]).toMatchObject({ synthetic: true, budget: 0, real: 25_300_00, gap: 25_300_00 });
  });

  it('TJM manquant : jours comptés pour 0 €, signalé', () => {
    const v = budgetLines(LINES, [{ ...INTERNAL[0], tjm: null }], []);
    expect(v[0].real).toBe(0);
    expect(v[0].sources[0].basis).toBe('46 j · TJM manquant');
    expect(projectAlerts(totals(v), 10, 'EN_COURS', { missingTjm: true }).map((a) => a.kind)).toContain('TJM_MANQUANT');
  });

  it('alertes : dérive (consommé ≫ avancement) et dépassement, sauf projet clos pour la dérive', () => {
    const t = { budget: 150_000_00, committed: 0, real: 98_000_00, remaining: 74_500_00, landing: 172_500_00 };
    const alerts = projectAlerts(t, 35, 'EN_COURS');
    expect(alerts.map((a) => a.kind)).toEqual(['DERIVE', 'DEPASSEMENT']);
    expect(alerts[0].message).toBe('65 % du budget consommé pour 35 % d’avancement.');
    expect(alerts[1].message).toContain('+22');
    expect(projectAlerts(t, 35, 'CLOS').map((a) => a.kind)).toEqual(['DEPASSEMENT']);
    expect(projectAlerts({ ...t, landing: 150_000_00 }, 60, 'EN_COURS')).toEqual([]);
  });
});

describe('courbe cumulée', () => {
  it('mois entre deux dates', () => {
    expect(monthsBetween('2026-11-15', '2027-02-01')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
    expect(monthsBetween('2026-11-15', '2026-11-30')).toEqual(['2026-11']);
  });

  it('prévu linéaire, réel jusqu’au mois courant, atterrissage jusqu’à la fin', () => {
    const real = new Map([['2026-10', 30_00], ['2026-11', 30_00]]);
    const c = budgetCurve('2026-10-01', '2027-01-31', '2026-11-20', 100_00, real, 120_00);
    expect(c.map((p) => p.month)).toEqual(['2026-10', '2026-11', '2026-12', '2027-01']);
    expect(c.map((p) => p.planned)).toEqual([25_00, 50_00, 75_00, 100_00]);
    expect(c.map((p) => p.real)).toEqual([30_00, 60_00, null, null]);
    expect(c.map((p) => p.forecast)).toEqual([null, 60_00, 90_00, 120_00]);
  });

  it('projet terminé dans le passé : réel sur toute la durée, pas d’atterrissage', () => {
    const c = budgetCurve('2026-01-01', '2026-02-28', '2026-11-20', 100_00, new Map([['2026-01', 40_00]]), 40_00);
    expect(c.at(-1)).toMatchObject({ month: '2026-11', planned: 100_00, real: 40_00 });
  });
});
