import { describe, expect, it } from 'vitest';
import { addDays, barGeometry, createsCycle, daysBetween, dependencyConflicts, shiftDates, timelineWindow } from './feuille-de-route';

describe('frise', () => {
  it('fenêtre de mois : bornes, durée, colonnes proportionnelles aux jours', () => {
    const w = timelineWindow('2026-11', 3);
    expect(w).toMatchObject({ start: '2026-11-01', end: '2027-01-31', days: 92 });
    expect(w.months.map((m) => m.month)).toEqual(['2026-11', '2026-12', '2027-01']);
    expect(w.months[0].left).toBe(0);
    expect(w.months[1].left).toBeCloseTo((30 / 92) * 100);
    expect(w.months.reduce((n, m) => n + m.width, 0)).toBeCloseTo(100);
    expect(timelineWindow('2026-12', 2).end).toBe('2027-01-31');
  });

  it('barre coupée aux bords de la fenêtre, absente si hors fenêtre', () => {
    const w = timelineWindow('2026-11', 3);
    expect(barGeometry(w, '2026-11-01', '2026-11-30')).toMatchObject({ left: 0, clipStart: false, clipEnd: false });
    expect(barGeometry(w, '2026-11-01', '2026-11-30')!.width).toBeCloseTo((30 / 92) * 100);
    expect(barGeometry(w, '2026-06-01', '2027-06-30')).toMatchObject({ left: 0, width: 100, clipStart: true, clipEnd: true });
    expect(barGeometry(w, '2027-03-01', '2027-04-01')).toBeNull();
  });

  it('dates : ajout de jours, écart, déplacement et redimensionnement', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(daysBetween('2026-11-01', '2027-01-01')).toBe(61);
    expect(shiftDates('2026-11-01', '2026-11-30', 7, 'move')).toEqual({ startDate: '2026-11-08', endDate: '2026-12-07' });
    expect(shiftDates('2026-11-01', '2026-11-30', -7, 'resize')).toEqual({ startDate: '2026-11-01', endDate: '2026-11-23' });
    expect(shiftDates('2026-11-01', '2026-11-05', -30, 'resize')).toEqual({ startDate: '2026-11-01', endDate: '2026-11-01' });
  });
});

describe('dépendances', () => {
  const P = [
    { id: 'a', name: 'Audit', startDate: '2026-10-01', endDate: '2026-11-15', dependsOn: [] },
    { id: 'b', name: 'Migration', startDate: '2026-11-10', endDate: '2027-03-31', dependsOn: ['a'] },
    { id: 'c', name: 'Data', startDate: '2027-04-01', endDate: '2027-06-30', dependsOn: ['b'] },
  ];

  it('signale un projet qui démarre avant la fin de son prédécesseur', () => {
    expect([...dependencyConflicts(P)]).toEqual([['b', ['Audit']]]);
  });

  it('refuse les cycles', () => {
    const edges = [{ projectId: 'b', dependsOnId: 'a' }, { projectId: 'c', dependsOnId: 'b' }];
    expect(createsCycle(edges, 'a', 'c')).toBe(true);
    expect(createsCycle(edges, 'a', 'a')).toBe(true);
    expect(createsCycle(edges, 'c', 'a')).toBe(false);
  });
});
