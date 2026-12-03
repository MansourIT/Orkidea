import { describe, expect, it } from 'vitest';
import { parisDateTime } from './dates';
describe('dates à Paris', () => {
  it('horodatage UTC affiché à l’heure de Paris, y compris après minuit', () => {
    expect(parisDateTime('2026-12-02T10:15:00.000Z')).toBe('02/12/2026 11:15');
    expect(parisDateTime('2026-12-03T23:30:00.000Z')).toBe('04/12/2026 00:30');
    expect(parisDateTime('2026-07-01T22:30:00.000Z')).toBe('02/07/2026 00:30'); // heure d'été
  });
});
