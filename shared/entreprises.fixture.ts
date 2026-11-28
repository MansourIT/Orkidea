/** Réponse au format de l'API Recherche d'entreprises (champs utiles seulement). */
export const SAMPLE_RESULT = {
  siren: '552081317',
  nom_complet: 'ELECTRICITE DE FRANCE (EDF)',
  nom_raison_sociale: 'ELECTRICITE DE FRANCE',
  activite_principale: '35.11Z',
  etat_administratif: 'A',
  date_creation: '1955-01-01',
  siege: {
    siret: '55208131766522',
    numero_voie: '22-30',
    type_voie: 'AVENUE',
    libelle_voie: 'DE WAGRAM',
    complement_adresse: null,
    code_postal: '75008',
    libelle_commune: 'PARIS',
    etat_administratif: 'A',
    est_siege: true,
    adresse: '22-30 AVENUE DE WAGRAM 75008 PARIS',
  },
  matching_etablissements: [
    { siret: '55208131700123', adresse: '1 PLACE PLEYEL 93200 SAINT-DENIS', code_postal: '93200', libelle_commune: 'SAINT-DENIS', etat_administratif: 'F', est_siege: false },
  ],
  dirigeants: [
    { type_dirigeant: 'personne morale', denomination: 'KPMG SA', qualite: 'Commissaire aux comptes titulaire', siren: '775726417' },
    { type_dirigeant: 'personne physique', nom: 'DE LA FONTAINE', prenoms: 'JEAN-PIERRE MARIE', qualite: 'Président-directeur général' },
  ],
};
