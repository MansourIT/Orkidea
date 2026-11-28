import { describe, expect, it } from 'vitest';
import { isSiren, isSiret, normalizeCompanyQuery, personName, toCompanyLookup, toCompanyLookups, vatNumberFromSiren } from './entreprises';
import { SAMPLE_RESULT } from './entreprises.fixture';

describe('identifiants', () => {
  it('contrôle la clé de Luhn du SIREN et du SIRET', () => {
    expect(isSiren('552081317')).toBe(true);
    expect(isSiren('552081318')).toBe(false);
    expect(isSiren('55208131')).toBe(false);
    expect(isSiret('55208131766522')).toBe(true);
    expect(isSiret('55208131766523')).toBe(false);
  });

  it('calcule le n° de TVA intracommunautaire depuis le SIREN', () => {
    expect(vatNumberFromSiren('552081317')).toBe('FR03552081317');
    expect(vatNumberFromSiren('130025265')).toBe('FR07130025265');
  });

  it('recolle un SIREN ou un SIRET saisi avec des espaces', () => {
    expect(normalizeCompanyQuery(' 552 081 317 ')).toBe('552081317');
    expect(normalizeCompanyQuery('552 081 317 66522')).toBe('55208131766522');
    expect(normalizeCompanyQuery('  electricite   de france ')).toBe('electricite de france');
  });

  it('met les noms de personnes en casse usuelle', () => {
    expect(personName('JEAN-PIERRE DE LA FONTAINE')).toBe('Jean-Pierre de la Fontaine');
    expect(personName("MARIE D'ARC")).toBe("Marie d'Arc");
  });
});

describe('toCompanyLookup', () => {
  it('retient le siège, l’adresse, la TVA et le premier dirigeant personne physique', () => {
    expect(toCompanyLookup(SAMPLE_RESULT)).toEqual({
      siren: '552081317',
      siret: '55208131766522',
      name: 'ELECTRICITE DE FRANCE',
      address: '22-30 AVENUE DE WAGRAM',
      postalCode: '75008',
      city: 'PARIS',
      vatNumber: 'FR03552081317',
      nafCode: '35.11Z',
      active: true,
      isHeadOffice: true,
      creationDate: '1955-01-01',
      representative: { name: 'Jean-Pierre de la Fontaine', role: 'Président-directeur général' },
    });
  });

  it('retient l’établissement dont le SIRET a été recherché, et signale sa fermeture', () => {
    const c = toCompanyLookups({ results: [SAMPLE_RESULT] }, '55208131700123')[0];
    expect(c).toMatchObject({ siret: '55208131700123', address: '1 PLACE PLEYEL', postalCode: '93200', city: 'SAINT-DENIS', active: false, isHeadOffice: false });
  });

  it('ignore les résultats incomplets et tolère les champs absents', () => {
    expect(toCompanyLookup({ nom_complet: 'SANS SIREN' })).toBeNull();
    expect(toCompanyLookup({ siren: '552081317' })).toBeNull();
    expect(toCompanyLookup({ siren: '552081317', nom_complet: 'X' })).toMatchObject({ siret: null, address: null, representative: null, active: true });
    expect(toCompanyLookups({ results: 'oops' }, 'x')).toEqual([]);
    expect(toCompanyLookups(null, 'x')).toEqual([]);
  });

  it('signale une entreprise cessée', () => {
    expect(toCompanyLookup({ ...SAMPLE_RESULT, etat_administratif: 'C' })?.active).toBe(false);
  });
});
