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
