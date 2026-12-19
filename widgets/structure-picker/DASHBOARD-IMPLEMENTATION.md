# Assistant Structures — incrément 1 : socle de lecture

Référence de conception validée le 18/12/2026 : [issue #89](https://github.com/djibian/grist-widgets/issues/89) et commentaires techniques 1–3. Cet incrément est une **prévisualisation isolée non activée**. L'entrée historique `index.html`, les données Grist et les ACL ne sont pas modifiées. La PR #88 reste une source de composants et de tests, non une base à fusionner en bloc.

## Ce qui est implémenté

- `dashboard-reader.js` : projection stricte des colonnes associées sur la vue accessible, accès « read table », aucune lecture d'autres tables, aucun stockage, appel externe de recherche ou écriture. Les références sont demandées en IDs plutôt qu'en valeurs affichées (voir la [documentation Grist](https://support.getgrist.com/code/interfaces/grist_plugin_api.FetchSelectedOptions/)).
- `dashboard-model.js` : quatre statuts, état GPS (le Bool natif fait autorité), rapprochements préliminaires, ordre de priorité 62, sélection et regroupement des fusions visibles, recherche libre, filtres. Réutilise les utilitaires de normalisation et d'immatriculation de `search.js`.
- `dashboard.html` : tableau de bord et consultation plein espace, retour à la liste sans perdre recherche/filtre. Aucun parcours d'écriture. Les états indéterminables sont signalés. Aucun accès aux données élèves.
- `tests/dashboard.test.mjs` : tests déterministes, inclus par le glob de la suite structure-picker.

## Prévisualisation

Dans un widget personnalisé indépendant **sur dev2 work seulement**, choisir la table Structures_de_stage, autoriser la lecture de la table et associer Nom_usuel, Adresse, Statut ainsi que les champs facultatifs disponibles (GPS_Confirme et Fusion_vers sont futurs). Utiliser la page `widgets/structure-picker/dashboard.html` de la preview de cet incrément. Ne pas remplacer le widget opérationnel ou retirer ses vues. Ne pas utiliser cette preview sur le document de référence avant qualification.

## Limites / gates

- Le flux Grist `onRecords` peut être filtré, incomplet et soumis aux ACL : aucune prétention d'exhaustivité, de validation métier ou de contrôle d'accès natif qualifié.
- Le classement pur accepte une projection autorisée des relations de stages (« own », « other », « none » uniquement si exhaustivité prouvée, « unknown »). La lecture réelle des relations et le rattachement au PP seront branchés après qualification Q2 ; la preview ne les demande pas et l'annonce. Pas de compte de stages par classe.
- Le rapprochement sérieux préliminaire se limite à un nom spécifique et une adresse numérotée précise identiques, sans conflit de coordonnées confirmées. Noms génériques, mêmes SIRET, ruralité, autres formes d'adresse ou coordonnées divergentes ne sont pas assimilés automatiquement. C'est un sous-ensemble des règles cibles ; aucun verdict d'absence de doublon et aucune validation fondée sur ce détecteur. Les correspondances avec refusées ne sont que des avertissements. Q4 reste nécessaire.
- Les marqueurs de fusion/GPS sont lus si présents, mais aucune migration ni opération de fusion. En cas de cible absente de la vue, état de fusion indéterminé. Aucun transfert, changement de statut ou suppression.
- La priorité de classe, l'investigation progressive, le brouillon, les écritures conditionnelles, la carte, l'affectation et les ACL effectives restent à implémenter/qualifier. Le code de cette preview n'autorise aucun de ces usages.

## Tests

`node --test widgets/structure-picker/tests/dashboard.test.mjs` depuis la racine. Le contrat local et les tests CI ne remplacent pas une session Grist PP réelle ni les garanties Q2/Q3/Q4.


## Incrément 2 — contexte global des stages et brouillon local

Prévisualisation conservée sur `dashboard.html`. Le widget ne lit pas d'autres tables, n'accède à aucun LinkKey et ne persiste aucune correction. Il ajoute un indicateur natif de présence de stage (aucun nom, identifiant élève, classe ou nombre de stages) et un brouillon unique de correction textuelle. Le brouillon ne modifie pas les données natives, recalcule les rapprochements locaux sur les valeurs proposées, signale la modification d'adresse et les changements externes, demande confirmation avant abandon et est supprimé si les données nécessaires cessent d'être accessibles. Aucune commande d'enregistrement ni investigation externe à ce stade. Le signal GPS de la ligne enregistrée reste distinct du diagnostic du brouillon.

### Installation sur suivi des stages dev3 (à réaliser par Emmanuel)

Aucune modification de document n'est effectuée par l'implémentation.

1. Table Structures_de_stage : ajouter la colonne calculée Bool `A_des_stages` (« A des stages »). Formule : `bool(Stages.lookupRecords(Structure_de_stage=$id))`. Cette présence est indépendante du filtre de la vue ; ne pas la remplacer par une déduction tirée de PP_autorises.
2. Restreindre la lecture de cette seule colonne aux profils prévus (propriétaire, direction active, PP actif), sans ouvrir de nouveaux droits sur la table ni sur Stages. Règle de lecture négative, condition `user.Access != OWNER and not (user.Personnel.Acces_Stages_Actif and (user.Personnel.Est_PP or user.Personnel.Acces_Direction))` ; permission -R seulement. Vérifier les sessions réelles dans dev3 avant reproduction en production. Une colonne masquée ou absente dans la vue est traitée comme inconnue.
3. Mapper « A des stages (natif) » vers `A_des_stages` ; associer aussi, si nécessaire, les trois nouveaux champs facultatifs de brouillon Téléphone (`Telephone`), Courriel (`Courriel`), Site web (`Site_web`). Les anciens mappings restent compatibles. L'accès « read table » suffit.
4. Contrôler les filtres par présence : sur dev3, la consultation de référence a observé 77 stages, 69 structures distinctes référencées sur 80, soit 69 avec stage et 11 sans, sous réserve d'évolution des données. Dans le brouillon, modifier temporairement une adresse, vérifier la recalculation des rapprochements locaux, annuler un abandon puis confirmer, vérifier l'absence de changement Grist.

Le classement personnalisé « ma classe » nécessite encore une projection fiable et qualifiée d'appartenance native pour la session LinkKey ; aucune identité n'est déduite des noms ou de la visibilité partielle des classes. En l'absence de cette preuve, « Stage associé » et absence de stage sont distincts et les données non observables restent inconnues. Aucun élargissement des droits de lecture interclasses requis pour cet incrément. Le mode de travail complet (auto-investigation, propositions externes, coordonnées confirmées, choix/activités/caractéristiques, création, sauvegarde) reste à réaliser.

Tests : `node --test widgets/structure-picker/tests/dashboard*.test.mjs` (simulation des callbacks/DOM, non session réelle). Préserver les gates Q2–Q4.
