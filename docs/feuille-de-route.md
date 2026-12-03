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

## 1. Relances automatiques (sans IA)

Priorité suggérée : la plus utile au quotidien. Elle ne transmet aucune donnée à un tiers en dehors des emails Brevo.

**Existant** : l'échéance de dépôt (`submission.deadlineWorkingDay`, 3e jour ouvré par défaut) sert déjà au badge « en retard ». Le bouton « Relancer » des valideurs est manuel. La tâche planifiée quotidienne (3 h 17 UTC) ne fait que purger.

**Règles proposées**, réglables dans Paramètres → Relances (chacune désactivable, avec un interrupteur général et une pause par consultant) :

| Qui | Quand (par défaut) | Condition |
|---|---|---|
| Consultant | Veille du dernier jour ouvré du mois | CRA non soumis |
| Consultant | Jour de l'échéance, puis tous les 2 jours ouvrés, 3 fois au plus | CRA non soumis |
| Consultant | Lendemain d'un rejet | CRA rejeté non resoumis |
| Valideur client | 2 jours ouvrés sans réponse, puis tous les 3 jours ouvrés, 3 fois au plus (le nouveau lien invalide l'ancien) | CRA en attente |
| Admin | Copie de la dernière relance, avec la liste des retardataires | Après la 3e relance |

**Moteur**
- Une seconde tâche planifiée tourne les jours ouvrés vers 9 h, heure de Paris, jours fériés exclus.
- Une fonction pure partagée (`shared/relances.ts`) décide des envois.
- Une table `reminders` (CRA, destinataire, type, numéro) porte une contrainte d'unicité, pour qu'aucun email ne parte en double si la tâche est rejouée.

**Côté admin**
- Colonne « Dernière relance » (par exemple « 2/3, le 05/12 ») dans CRA du mois.
- Chaque relance tracée dans le journal du CRA.
- Aperçu des relances prévues au prochain passage.

**Points à valider** : les cadences et plafonds, l'heure d'envoi, la copie admin. Le plan gratuit de Brevo (300 emails par jour) suffit.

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

- **D** : contrôles automatiques avant émission des factures, et relances des factures impayées. Ces relances peuvent suivre des règles sur les échéances, sans IA.
- **E** : aide à la rédaction des contrats et assistant conversationnel (même prérequis de consentement que le lot B).

## 5. Pistes issues du comparatif avec Timizer

Comparatif du 29/11/2026, établi à partir d'annuaires de logiciels et de pages d'intégration, pas du site de l'éditeur.

Orkidea se distingue par un cycle complet dans un seul outil (contrat, CRA, facture, paiement), la gestion des astreintes, des données hébergées en UE sur son propre compte, et l'absence d'abonnement. Il lui manque, par ordre d'intérêt :

1. **Relances automatiques** : voir le point 1.
2. **Notes de frais** jointes au CRA (justificatifs en R2, lecture éventuelle du montant et de la TVA) et refacturées sur la facture du mois.
3. **Export ou connexion à l'outil comptable** (Pennylane, Qonto, Tiime, ou un export FEC), utile aussi pour le lot C.
4. **Signature électronique du CRA** par le client. Aujourd'hui, la validation est un clic horodaté et tracé, pas une signature eIDAS. Il faudrait passer par un prestataire de signature, par exemple Yousign, ce qui implique un coût et un sous-traitant de plus.
5. **Conformité des sous-traitants** (attestations URSSAF, Kbis, RC Pro, avec relances), seulement si Orkidea fait appel à des sous-traitants.

## À vérifier en production

- Recherche d'entreprises : tester avec un client connu et confirmer que tous les champs sont remplis. Le format de l'API n'a pas pu être vérifié depuis l'environnement de développement.
- Paramètres → Facturation : IBAN, BIC et n° de TVA renseignés ; SIRET et adresse complets pour chaque client facturé.
