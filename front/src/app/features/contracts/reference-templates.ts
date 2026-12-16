import portage from '../../../../../assets/contrat/model/contrat-portage-orkidea.md';
import altarea from '../../../../../assets/contrat/model/contrat-sous-traitance-dsi-altarea.md';

/** Trame de référence proposée à la création d'un modèle. */
export interface ReferenceTemplate {
  id: string;
  name: string;
  description: string;
  body: string;
}

/**
 * Trames mères conservées dans le dépôt (assets/contrat/model), embarquées à la compilation.
 * Pour en ajouter une : déposer le .md dans ce dossier puis le déclarer ici.
 */
export const REFERENCE_TEMPLATES: readonly ReferenceTemplate[] = [
  {
    id: 'portage-orkidea',
    name: 'Contrat de portage salarial Orkidea',
    description: 'Trame Orkidea : conditions générales, conditions particulières de la mission, annexes travail dissimulé, sécurité et RGPD.',
    body: normalize(portage),
  },
  {
    id: 'sous-traitance-dsi-altarea',
    name: 'Contrat de sous-traitance DSI (modèle client Altarea)',
    description: 'Contrat imposé par le client, repris tel quel ; seules les informations de la mission sont variables.',
    body: normalize(altarea),
  },
];

/** Fins de ligne Windows et BOM éventuels retirés, comme pour un fichier importé. */
function normalize(text: string): string {
  return text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
}
