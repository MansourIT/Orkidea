# Modèles de contrat de référence

Ce dossier conserve les trames mères des contrats Orkidea, versionnées avec le code, en attendant une GED.
Elles sont embarquées dans l'application à la compilation et proposées par défaut dans **Contrats › Modèles › Nouveau modèle › Trame de référence Orkidea**.

Pour ajouter une trame : déposez le `.md` ici, déclarez-le dans `front/src/app/features/contracts/reference-templates.ts` (nom, description) et ajoutez-le à `api/test/modele-reference.test.ts`.
Un modèle créé depuis une trame est une copie : modifier ensuite le fichier ne change pas les modèles déjà créés dans l'application.

| Fichier | Contenu |
| --- | --- |
| `contrat-portage-orkidea.md` | Contrat commercial de prestation de portage salarial (client ↔ Orkidea). Conditions générales, conditions particulières, annexes 1 à 3. |
| `contrat-sous-traitance-dsi-altarea.md` | Contrat de sous-traitance de la DSI Groupe Altarea (v20240219), transcrit fidèlement. Seules les informations de la mission sont remplacées par des variables. À utiliser quand le client impose son propre contrat. |

## Utiliser la trame

1. **Contrats › Modèles › Nouveau modèle**, puis choisir la trame sous « Trame de référence Orkidea ». L'import d'un fichier `.md` reste possible pour une autre trame.
2. Relire et **publier** le modèle.
3. Générer le contrat depuis l'assistant « Nouvelle mission » ou l'onglet Contrats. Le texte d'un contrat en brouillon reste ajustable avant émission.

Après une modification de la trame dans ce dossier, réimportez-la : l'application crée alors une nouvelle version du modèle.

## Structure

- **Conditions générales** : clauses stables, articles numérotés automatiquement (`## Article {{n}} – …`).
- **Conditions particulières** : tout ce qui change d'une mission à l'autre (objet, intervenant, interlocuteur, durée, lieu, suivi, prix, facturation). Leurs sections sont numérotées à la main de 1 à 8. Si vous ajoutez ou retirez une section, renumérotez la suite.
- **Annexes** : travail dissimulé, sécurité, données personnelles. Chacune commence sur une nouvelle page (`{{saut_de_page}}`).

Signataires : le représentant du client et celui d'Orkidea. Le salarié porté n'est pas partie au contrat commercial.

## Syntaxe

- `{{client.raison_sociale}}` : variable. La liste complète est dans la palette de l'éditeur de modèles (`shared/contrats/variables.ts`).
- `{{#si mission.validation_client}} … {{#sinon}} … {{/si}}` : paragraphe conditionnel (`{{#si non …}}` pour l'inverse).
- `{{n}}` : numéro d'article suivant. `{{saut_de_page}}` : nouvelle page, seul sur sa ligne.
- Mise en forme : `#`, `##`, `###`, listes `-`, `**gras**`, `*italique*`, `---`.

Un contrat ne peut pas être émis tant qu'une variable utilisée est vide, sauf `contrat.numero`, attribué à l'émission.

## Contrôle automatique

`api/test/modele-reference.test.ts` lit cette trame avec le moteur de l'application. Il vérifie qu'elle ne contient pas d'erreur, que rien ne manque avec une mission complète et que les articles sont numérotés sans trou. Lancez-le après chaque modification :

```
npx vitest run test/modele-reference.test.ts   (depuis api/)
```

## À faire relire par un juriste

- Mentions obligatoires du contrat commercial de portage (articles L. 1254-1 et suivants du Code du travail), notamment la date de fin de la prestation.
- Clause de non-sollicitation, qui peut gêner le salarié porté.
- Champs absents de la fiche client et donc du contrat : forme juridique, capital, RCS du client.
