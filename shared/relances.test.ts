import { describe, expect, it } from 'vitest';
import { addWorkingDays, dueRank, isWorkingDay, monthEndReminderDate, workingDaysBetween } from './relances';

const R = 'metropole' as const;

describe('calendrier des relances', () => {
  it('jours ouvrés : week-ends et fériés exclus', () => {
    expect(isWorkingDay('2026-12-04', R)).toBe(true); // vendredi
    expect(isWorkingDay('2026-12-05', R)).toBe(false); // samedi
    expect(isWorkingDay('2026-12-25', R)).toBe(false); // Noël
    expect(workingDaysBetween('2026-12-04', '2026-12-08', R)).toBe(2); // lundi 7, mardi 8
    expect(workingDaysBetween('2026-12-24', '2026-12-28', R)).toBe(1); // 25 férié, 26-27 week-end
    expect(addWorkingDays('2026-12-24', 1, R)).toBe('2026-12-28');
  });

  it('rappel de fin de mois : veille du dernier jour ouvré', () => {
    expect(monthEndReminderDate('2026-12', R)).toBe('2026-12-30'); // dernier jour ouvré : jeudi 31
    expect(monthEndReminderDate('2027-01', R)).toBe('2027-01-28'); // dernier jour ouvré : vendredi 29
  });

  it('rang dû : première à partir du début, suivantes tous les N jours, au plus `max`', () => {
    const due = (today: string, count: number, last: string | null) => dueRank(today, '2026-12-03', { count, last }, 2, 3, 'working', R);
    expect(due('2026-12-02', 0, null)).toBeNull();
    expect(due('2026-12-03', 0, null)).toBe(1);
    expect(due('2026-12-04', 1, '2026-12-03')).toBeNull(); // 1 jour ouvré seulement
    expect(due('2026-12-07', 1, '2026-12-03')).toBe(2); // vendredi 4 + lundi 7
    expect(due('2026-12-15', 3, '2026-12-09')).toBeNull(); // maximum atteint
    expect(dueRank('2026-12-10', '2026-12-01', { count: 1, last: '2026-12-03' }, 7, 3, 'calendar', R)).toBe(2);
    expect(dueRank('2026-12-09', '2026-12-01', { count: 1, last: '2026-12-03' }, 7, 3, 'calendar', R)).toBeNull();
  });
});
