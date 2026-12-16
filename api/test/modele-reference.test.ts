import { describe, expect, it } from 'vitest';
import { parseMarkdown, parseTemplate, renderTemplate, sampleContractData, stripMarkers } from '../../shared/contrats';
// Trame de référence conservée dans le dépôt (en attendant une GED). Lue telle quelle : le pool Workers n'a pas d'accès disque.
// @ts-ignore
import trame from '../../assets/contrat/model/contrat-portage-orkidea.md?raw';
// @ts-ignore
import trameAltarea from '../../assets/contrat/model/contrat-sous-traitance-dsi-altarea.md?raw';

const source = trame as string;

describe('Trame de référence du contrat de portage (assets/contrat/model)', () => {
  it('se lit sans erreur avec le moteur des modèles', () => {
    expect(parseTemplate(source).issues).toEqual([]);
  });

  it('rendue avec une mission complète : aucune donnée manquante sauf le numéro (attribué à l’émission)', () => {
    const data = sampleContractData('2026-12-01');
    const out = renderTemplate(parseTemplate(source), data);
    expect(out.missing).toEqual([]);
    expect(out.text).toContain('Garantie financière n° 0000 souscrite auprès de la Banque Exemple');
    expect(out.text).toContain('six cent cinquante euros');
    // Mission sans date de fin : plafond légal de 36 mois rappelé dans les Conditions particulières.
    expect(out.text).toContain('au plus tard au terme d’une durée de trente-six (36) mois');
    // 21 articles de Conditions générales numérotés de 1 à 21, sans trou.
    const articles = [...out.text.matchAll(/^## Article (\d+) –/gm)].map((m) => Number(m[1]));
    expect(articles).toEqual(Array.from({ length: 21 }, (_, i) => i + 1));
    expect(parseMarkdown(out.text).length).toBeGreaterThan(50);
  });

  it('sans validation client ni modalités : les paragraphes conditionnels disparaissent proprement', () => {
    const data = { ...sampleContractData('2026-12-01'), 'mission.validation_client': false, 'mission.validateur.nom': null, 'mission.validateur.email': null };
    const out = renderTemplate(parseTemplate(source), data);
    expect(out.missing).toEqual([]);
    expect(out.text).toContain('communiqué par écrit au Prestataire dès la signature du Contrat');
    expect(out.text).not.toContain('réputé validé');
  });
});

describe('Contrat de sous-traitance DSI Altarea transcrit (assets/contrat/model)', () => {
  const altarea = trameAltarea as string;

  it('se lit sans erreur ; 25 articles de Conditions générales comme l’original', () => {
    expect(parseTemplate(altarea).issues).toEqual([]);
    const out = renderTemplate(parseTemplate(altarea), sampleContractData('2026-12-01'));
    expect(out.missing).toEqual([]);
    const articles = [...out.text.matchAll(/^## Article (\d+) -/gm)].map((m) => Number(m[1]));
    // 25 articles numérotés automatiquement, puis les 8 des Conditions particulières (numérotés à la main).
    expect(articles).toEqual([...Array.from({ length: 25 }, (_, i) => i + 1), 1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('informations de la mission reprises dans les Conditions particulières', () => {
    const out = renderTemplate(parseTemplate(altarea), { ...sampleContractData('2026-12-01'), 'mission.date_fin': '31 mars 2027', 'mission.a_date_fin': true });
    const text = stripMarkers(out.text);
    expect(text).toContain('Le Contrat prend effet le 1er décembre 2026 et se termine le 31 mars 2027.');
    expect(text).toContain('**Intervenant désigné du prestataire :** Alex Consultant');
    expect(text).toContain('**Désigné de Société Exemple SA :** Claude Valideur');
    expect(text).toContain('TJM : **650 € HT**');
    expect(text).toContain('30 jours fin de mois');
    expect(text).toContain('par courrier électronique à contrats@exemple.fr');
  });
});
