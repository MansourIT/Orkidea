# Feuille de route

Évolutions étudiées, en attente de décision. Rien ici n'est développé ; chaque sujet sera repris par une analyse avant le code.

## Déjà en production (rappel)

- Génération des contrats de prestation (modèles Markdown, PDF numérotés, archivage R2).
- Astreintes et interventions dans le CRA, avec majorations de nuit et de week-end.
- Facturation depuis les CRA validés : factures, avoirs, PDF, suivi des paiements, journal des ventes (lot A).
- Fiche client pré-remplie depuis les registres publics (API Recherche d'entreprises : Sirene, RNE).

## 0. Module « Gestion de projets » (branche `feature/gestion-projets`)

Inspiré des outils de gestion de portefeuille de projets (PPM), avec un avantage propre : le réel se calcule tout seul depuis les CRA validés et les dépenses.

**Lot 1 (fait sur la branche, pas en production)**
- Portefeuille : indicateurs, filtres par statut, vue tableau ou cartes, création de projet.
- Fiche projet :
  - météo, statut, avancement, fin prévue ;
  - lignes budgétaires (prévu, engagé, réel, reste à faire, atterrissage, écart) ;
  - courbe cumulée ;
  - dépenses réelles ;
  - missions rattachées.
- Réel « Prestations internes » = jours des CRA validés ou clôturés des missions rattachées × TJM.
- Alertes :
  - dérive : 20 points ou plus entre consommé et avancement ;
  - dépassement de l'atterrissage ;
  - TJM manquant ;
  - CRA hors budget.
- Migration `0007_projets.sql`. La table `project_milestones` est prévue pour la feuille de route.

**Lot 2 (fait sur la branche) : feuille de route**
- Frise multi-projets sur 6, 12 ou 24 mois, navigation par période, regroupement par client, chef de projet ou statut.
- Jalons (atteints ou non) et dépendances entre projets, sans cycle. Un démarrage avant la fin d'un prédécesseur est signalé.
- Glisser une barre décale le projet, tirer son bord droit change la fin. Au clavier : ← → d'une semaine, Maj + ← → pour la fin.
- Impression pour le comité : menus masqués à l'impression.
- Migration `0008_dependances_projets.sql`.

**Lot 3 (fait sur la branche) : plan de charge**
- Grille consultants × mois (3, 6 ou 12 mois). Capacité = jours ouvrés − absences saisies dans les CRA.
- Jours prévus saisis par consultant, projet et mois. 0 retire l'affectation.
- Réel des CRA soumis, validés ou clôturés, par projet et hors projet.
- Niveaux d'occupation :
  - disponible : moins de 50 % ;
  - partiel : de 50 à 89 % ;
  - plein : de 90 à 100 % ;
  - surchargé : au-delà de 100 %.
- Total de l'équipe par mois.
- Migration `0009_plan_de_charge.sql`.

**Lot 4 (fait sur la branche) : pilotage et arbitrage**
- Valeur et risque (de 1 à 5) sur chaque projet.
- Demandes de projets :
  - intitulé, client, demandeur, budget estimé, démarrage souhaité ;
  - notes de valeur, d'urgence et de risque ;
  - score de priorité sur 100 (valeur 50 %, urgence 30 %, faible risque 20 %).
- Décisions possibles :
  - mettre à l'étude ;
  - refuser, avec un motif obligatoire ;
  - rouvrir ;
  - accepter : crée le projet en cadrage, avec une ligne « Budget estimé », la valeur et le risque.
- Matrice valeur / risque des projets en cours et des demandes ouvertes, en quatre quadrants :
  - à lancer ;
  - à sécuriser ;
  - gains rapides ;
  - à questionner.
- Migration `0010_arbitrage.sql`.

**Lot 5 (fait sur la branche) : synthèse comité et historique**
- Historique des arbitrages : chaque création, modification, mise à l'étude, refus, réouverture, acceptation et suppression d'une demande, avec son auteur. L'intitulé est conservé même si la demande est supprimée.
- Synthèse pour le comité, sur 30, 60 ou 90 jours :
  - indicateurs : budget, consommé, atterrissage, météo ;
  - projets en cours, les plus à risque d'abord ;
  - jalons en retard et à venir ;
  - demandes à arbitrer ;
  - décisions récentes.
- Export PDF A4 paysage aux couleurs d'Orkidea. Dates et heures à l'heure de Paris.
- Migration `0011_historique_arbitrages.sql`.

Le module est complet. Il passera en production avec la PR finale de la branche.

## 1. Relances automatiques, sans IA (fait sur la branche `feature/gestion-projets`)

Les emails passent par Brevo, et aucune donnée n'est envoyée à un autre tiers. Réglages dans **Administration → Pilotage → Relances**.

- **Interrupteur général, désactivé par défaut.** L'aperçu des relances du jour reste visible pour vérifier avant d'activer.
- **Relances :**

| Qui | Quand (par défaut, modifiable) | Condition |
|---|---|---|
| Consultant | Veille du dernier jour ouvré du mois, une fois | CRA du mois non soumis |
| Consultant | Date limite de soumission, puis tous les 2 jours ouvrés, 3 fois au plus | CRA du mois précédent non soumis |
| Consultant | Jour ouvré suivant le rejet, puis selon la même cadence | CRA rejeté non resoumis (motif rappelé) |
| Valideur client | 2 jours ouvrés après la demande, puis tous les 3 jours ouvrés, 3 fois au plus | Validation en attente. Le nouveau lien invalide l'ancien, et la relance est tracée dans l'historique du CRA (« système ») |
| Client | 1 jour après l'échéance, puis tous les 7 jours, 3 fois au plus | Facture émise ou envoyée, non payée, à l'email de facturation du client |
| Admin | Copie quand une série atteint sa dernière relance, en cas d'échec d'envoi, ou si une facture échue n'a pas d'email de facturation | |

- **Moteur :**
  - tâche planifiée `13 8 * * 1-5` (UTC), soit environ 9 h à Paris l'hiver et 10 h l'été, jours fériés exclus ;
  - calendrier dans `shared/relances.ts` ;
  - journal `reminders` avec une clé (série, rang) : aucun doublon, même si l'envoi est rejoué ;
  - un envoi en échec est retenté au passage suivant.
- **Écran Relances :** réglages, aperçu des relances prévues aujourd'hui, bouton « Envoyer maintenant », journal des envois.
- **Écran « CRA du mois » :** chaque consultant affiche « Relancé le 05/12 · 2/3 ».
- **Migration** `0012_relances.sql`.

**Pas fait** : la pause des relances pour un consultant donné, prévue dans le plan. Il faut pour l'instant décocher le type de relance pour tout le monde.

## 2. Lot B : assistance IA sur les CRA (API Claude)

Exemples : relances rédigées selon le contexte, détection d'anomalies dans les CRA (jours manquants, incohérences avec la mission), résumé mensuel pour l'admin.

**Prérequis**
- Accord explicite pour transmettre des données (noms des consultants, contenu des CRA) à l'API Claude d'Anthropic.
- Mise à jour du registre des traitements RGPD.
- Choix du mode : validation humaine avant chaque envoi, ou envoi automatique.

## 3. Lot C : réforme de la facturation électronique

- Réception des factures électroniques obligatoire depuis le 1er septembre 2026.
- Émission et e-reporting obligatoires pour les PME et micro-entreprises au 1er septembre 2027, via une plateforme agréée (PA, ex-PDP). Calendrier tiré de guides d'éditeurs, à confirmer auprès de la DGFiP.
- L'application ne devient pas plateforme agréée : elle transmet ses factures (Factur-X ou UBL) à la PA choisie.

**Prérequis** : choisir la plateforme agréée, quelques mois avant septembre 2027. Si l'outil comptable retenu (point 5.3) est lui-même PA, les deux sujets se rejoignent.

## 4. Lots D et E

- **D** (fait sur la branche) :
  - relances des factures impayées (voir le point 1) ;
  - contrôles non bloquants avant l'émission : montant nul, ligne à zéro, client sans email de facturation, facture déjà émise pour la même mission et le même mois.
- **E** : aide à la rédaction des contrats et assistant conversationnel (même prérequis de consentement que le lot B).

## 5. Pistes issues du comparatif avec Timizer

Comparatif du 29/11/2026, établi à partir d'annuaires de logiciels et de pages d'intégration, pas du site de l'éditeur.

Orkidea se distingue par un cycle complet dans un seul outil (contrat, CRA, facture, paiement), la gestion des astreintes, des données hébergées en UE sur son propre compte, et l'absence d'abonnement. Il lui manque, par ordre d'intérêt :

1. **Relances automatiques** : voir le point 1.
2. **Notes de frais** : fait (branche `feature/gestion-projets`). Dépenses saisies sous le CRA du mois (date, catégorie, TTC, TVA, mission), justificatif photo ou PDF de 5 Mo au plus dans R2, figées à la soumission du CRA, visibles dans le panneau de détail de l'administration. Les dépenses marquées « refacturer » sont ajoutées au montant HT sur la facture de la mission du mois. Reste à faire : lecture automatique du montant et de la TVA sur la photo (même prérequis de consentement que le lot B).
3. **Export comptable** : fait (branche `feature/gestion-projets`), menu Commercial → Export comptable. Pour une période : écritures des ventes (factures et avoirs émis), des règlements reçus (lettrés avec leur facture) et des notes de frais des CRA soumis, au format FEC (18 colonnes, tabulations) que Pennylane, Tiime, Qonto ou le cabinet importent. Plan comptable et codes journaux modifiables ; comptes auxiliaires dérivés du nom du client (C…) ou du consultant (S…). Ce fichier ne remplace pas le FEC légal de la société, produit par son logiciel comptable.
   - À faire valider par l'expert-comptable : les comptes proposés (706000, 708500, 445710, 512000, 445660, 421000, 6251/6256/628) et le traitement des notes de frais en portage.
   - Reste possible : connexion directe par API à l'outil comptable, une fois l'outil choisi (lien avec le lot C).
4. **Signature électronique du CRA** par le client. Aujourd'hui, la validation est un clic horodaté et tracé, pas une signature eIDAS. Il faudrait passer par un prestataire de signature, par exemple Yousign, ce qui implique un coût et un sous-traitant de plus.
5. **Conformité des sous-traitants** (attestations URSSAF, Kbis, RC Pro, avec relances), seulement si Orkidea fait appel à des sous-traitants.

## À vérifier en production

- Recherche d'entreprises : tester avec un client connu et confirmer que tous les champs sont remplis. Le format de l'API n'a pas pu être vérifié depuis l'environnement de développement.
- Paramètres → Facturation : IBAN, BIC et n° de TVA renseignés ; SIRET et adresse complets pour chaque client facturé.
