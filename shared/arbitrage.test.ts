import { describe, expect, it } from 'vitest';
import { isScale, priorityScore, quadrant } from './arbitrage';

describe('arbitrage', () => {
  it('score de priorité : valeur 50 %, urgence 30 %, faible risque 20 %', () => {
    expect(priorityScore(5, 5, 1)).toBe(100);
    expect(priorityScore(1, 1, 5)).toBe(0);
    expect(priorityScore(3, 3, 3)).toBe(50);
    expect(priorityScore(5, 1, 5)).toBe(50);
    expect(priorityScore(4, 5, 2)).toBeGreaterThan(priorityScore(4, 2, 2));
  });

  it('quadrants de la matrice valeur / risque', () => {
    expect(quadrant(5, 2)).toBe('PRIORITAIRE');
    expect(quadrant(3, 4)).toBe('A_SECURISER');
    expect(quadrant(2, 1)).toBe('GAINS_RAPIDES');
    expect(quadrant(1, 5)).toBe('A_QUESTIONNER');
  });

  it('échelle de 1 à 5', () => {
    expect([1, 3, 5].every(isScale)).toBe(true);
    expect([0, 6, 2.5, '3'].some(isScale)).toBe(false);
  });
});
