import type { ProjectStatus, ProjectWeather } from '@shared/projets';

/** Pastilles de statut et de météo des projets (couleurs de la charte, texte lisible ≥ 4,5:1). */
export const STATUS_CLASSES: Record<ProjectStatus, string> = {
  CADRAGE: 'bg-sky-50 text-sky-800',
  EN_COURS: 'bg-orchid-50 text-orchid-700',
  SUSPENDU: 'bg-amber-50 text-amber-900',
  CLOS: 'bg-slate-100 text-slate-700',
};

export const WEATHER: Record<ProjectWeather, { icon: string; classes: string }> = {
  SOLEIL: { icon: 'lucideSun', classes: 'bg-emerald-50 text-emerald-800' },
  NUAGES: { icon: 'lucideCloud', classes: 'bg-amber-50 text-amber-900' },
  ORAGE: { icon: 'lucideCloudLightning', classes: 'bg-red-50 text-red-800' },
};

/** Montant en euros entiers pour les indicateurs (les centimes restent dans les tableaux). */
export const euros = (cents: number) => `${Math.round(cents / 100).toLocaleString('fr-FR').replace(/\s/g, ' ')} €`;
