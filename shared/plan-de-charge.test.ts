import { describe, expect, it } from 'vitest';
import { capacityCell, isValidDays, loadLevel, type CapacityConsultant } from './plan-de-charge';

describe('plan de charge', () => {
  it('niveaux d’occupation', () => {
    expect(loadLevel(5, 20)).toBe('LIBRE');
    expect(loadLevel(10, 20)).toBe('PARTIEL');
    expect(loadLevel(18, 20)).toBe('PLEIN');
    expect(loadLevel(20, 20)).toBe('PLEIN');
    expect(loadLevel(21, 20)).toBe('SURCHARGE');
    expect(loadLevel(0, 0)).toBe('LIBRE');
    expect(loadLevel(1, 0)).toBe('SURCHARGE');
  });

  it('cellule : capacité = jours ouvrés − absences, prévu cumulé, réel projets + hors projet', () => {
    const c: CapacityConsultant = {
      id: 'u', name: 'Jean', absences: { '2026-12': 5 }, otherReal: { '2026-12': 2 },
      rows: [
        { projectId: 'a', project: 'A', status: 'EN_COURS', planned: { '2026-12': 10 }, real: { '2026-12': 3 } },
        { projectId: 'b', project: 'B', status: 'EN_COURS', planned: { '2026-12': 6.5 }, real: {} },
      ],
    };
    expect(capacityCell(c, '2026-12', 22)).toEqual({ capacity: 17, planned: 16.5, real: 5, level: 'PLEIN', pct: 97 });
    expect(capacityCell(c, '2027-01', 21)).toEqual({ capacity: 21, planned: 0, real: 0, level: 'LIBRE', pct: 0 });
  });

  it('jours saisis : 0 à 31 par demi-journée', () => {
    expect([0, 0.5, 12, 31].every(isValidDays)).toBe(true);
    expect([-1, 0.3, 31.5, Number.NaN].some(isValidDays)).toBe(false);
  });
});
