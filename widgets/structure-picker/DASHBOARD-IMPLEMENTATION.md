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

## Incrément 3 — priorité personnelle et premières observations publiques

### Installation sur dev3 (manuelle, après déploiement de la preview)
Le signal personnel est **optionnel**. Il ne contient ni identité ni compte de stages, et ne lit pas d'autres tables depuis le widget. Ne pas mapper une autre colonne Bool à sa place.

1. Dans Structures_de_stage, créer une **colonne calculée Bool** d'ID exact `Stage_de_ma_classe`, libellé « Stage de ma classe ». Formule : `bool($PP_autorises)`. La formule seule signifie « au moins un PP rattaché » : elle n'est PAS personnalisée.
2. Associer « Stage de ma classe (signal ACL) » dans le widget à cette colonne exacte (tant que le propriétaire peut la sélectionner). Si la colonne devient indisponible après ACL, vérifier dans une session PP que le mapping subsiste ; sinon retirer ce mapping et ne pas activer ce signal. Ne pas utiliser cette colonne dans les filtres techniques ou règles des autres pages.
3. **Immédiatement** ajouter une règle de lecture sur cette seule colonne, en tête de son groupe de règles, sans autorisation positive qui ouvrirait des lectures supplémentaires :
   `user.Access == OWNER or not (user.Personnel.Acces_Stages_Actif and user.Personnel.Est_PP and user.Personnel.id in rec.PP_autorises)` ; permission **-R seulement**. Ne pas étendre cette règle à la table entière. Retirer tout privilège positif R antérieur dans ce groupe qui neutraliserait cette condition. Laisser les droits existants sur les autres colonnes, sur Stages et sur Enseignants inchangés. Le propriétaire n'a volontairement pas de priorité personnelle dans sa session administrative.
4. Qualifier avec deux sessions PP réelles ayant des classes différentes : seulement les structures associées à au moins un stage de leurs classes doivent porter le libellé, figurer dans le filtre « Stages de ma classe » et être prioritaires derrière les fusions ; les stages d'autres classes restent « Stage associé » et les structures sans stage restent sans stage. Comparer les fiches communes aux deux PP et les fiches propres à chacun. Session direction non PP/propriétaire/nonPP : aucun libellé personnel. Vérifier la navigation et la saisie par formulaire élève. Si la colonne est entièrement masquée ou le mapping absent, pas de signal personnel ; si global absent ou contradictoire, pas de priorité personnelle. Ne rien modifier dans les ACL des autres colonnes pour obtenir ce signal. Grist applique les règles de colonne avant les règles de table ; la censure par cellule et le maintien du mapping doivent néanmoins être vérifiés sur le Grist déployé. Ne reproduire la règle en production qu'après ces tests (la preview reste distincte).
5. Aucun nouveau mapping pour la recherche publique ; accès read table inchangé.

### Investigation initiale
Sur « Préparer des corrections », une première phase automatique est lancée uniquement si le nom/adresse/immatriculation visible et utilisable permettent une investigation. Aucune requête au chargement du tableau de bord. Au plus deux sources indépendantes en parallèle : Géoplateforme (au plus cinq propositions de localisation, aucune confirmation GPS), et Annuaire (SIRET/SIREN exact ou nom avec code postal ; sans code postal, préférence 44/85 ; au plus 12 établissements, pas de substitution du siège). On ne transmet que l'identité/adresse de structure requise ; pas de contacts, données élèves, personnels ou identifiants Grist. Source Annuaire : réutilisation de l'adaptateur existant avec snapshots et sessionStorage désactivés pour ce nouvel appel, intervalle 1,8 s et Retry-After conservés. Une Map mémoire de 100 entrées maximum, TTL 20 min, vidée à l'abandon du brouillon ou perte d'accès ; erreurs non mises en cache. Temps maximum de 12 s pour les deux actions, résultats progressifs, annulation et garde de génération ; toute modification des données de recherche écarte les résultats précédents, pas de relance à chaque frappe. Relance explicite après correction, ou pour rafraîchir. Le choix humain d'une adresse alimente le brouillon uniquement, avec origine Géoplateforme. Les infos Annuaire sont des observations de site et de raison sociale, pas des valeurs automatiquement retenues. Pas de confirmation GPS, aucune écriture Grist, aucune inférence d'absence de doublon.

### Contrôles manuels
- Préparer les corrections sur une fiche à vérifier, confirmer que les deux sources apparaissent progressivement si elles ont une requête éligible. Essayer de retenir une adresse proposée ; seul le brouillon doit changer et les rapprochements locaux sont recalculés.
- Modifier le nom/adresse pendant la recherche, vérifier que les résultats précédents disparaissent et qu'aucune réponse tardive ne s'affiche. Relancer explicitement. Abandonner ou retourner au tableau de bord et vérifier que les valeurs Grist n'ont pas changé.
- Tester une adresse imprécise ou une structure sans résultat Annuaire : le brouillon reste utilisable. Ne pas confondre absence de résultat dans une première recherche limitée avec absence de structure.
- L'élargissement adaptatif, les questions discriminantes, les sources sectorielles, les propositions juridiques et contacts contextualisées, la carte de confirmation et les commandes natives restent des chantiers ultérieurs. Aucun effet sur le widget d'affectation à ce stade. Q2–Q4 non qualifiées.

Tests locaux : `node --test widgets/structure-picker/tests/dashboard*.test.mjs` (22 tests, inclut DOM simulé, sources simulées, conflit, annulation, timeout, cache, origine). Les sources live et les ACL/mappings en session PP n'ont pas été qualifiés par ces tests.

## Correctif incrément 3 — le verrou de page et le contexte de session

**Le test réel d'Emmanuel a invalidé la règle refusant R au propriétaire** : Grist supprime alors le mapping (et Gia ne peut plus accéder aux métadonnées censurées). La page Assistant structures contient par ailleurs le widget masqué 69 de la table Verrou, également utilisé par dix autres pages. Il ne faut pas élargir les droits sur Verrou. Les instructions ci-dessous remplacent les étapes 1–4 du signal personnel ci-dessus. La colonne calculée existante reste inchangée.

1. Remplacer la condition -R de la colonne `Stage_de_ma_classe` par `user.Access != OWNER and not (user.Personnel.Acces_Stages_Actif and user.Personnel.Est_PP and user.Personnel.id in rec.PP_autorises)`. C'est une règle négative de colonne uniquement, pas de nouveau droit sur les autres colonnes. Le propriétaire conserve le mapping exact ; le Bool n'est jamais interprété comme personnel dans le mode global.
2. Sur la seule page Assistant structures, créer un widget technique de table **Verrou_assistant_structures** (ID exact), sans créer de nouvelle page de navigation. Colonne **Mode** Text, deux seules lignes : **GLOBAL**, **PP**. Pas d'autre donnée. Conserver Verrou intact et remplacer uniquement le widget masqué 69 par ce nouveau widget masqué/réduit. Ne pas supprimer la table Verrou.
3. Dans les règles de la nouvelle table, de haut en bas :
   - `user.Access == OWNER`: +R+U+C+D.
   - `not (user.Personnel.Acces_Stages_Actif and (user.Personnel.Est_PP or user.Personnel.Acces_Direction))`: -R-U-C-D.
   - `user.Personnel.Est_PP and rec.Mode == "PP"`: +R-U-C-D.
   - `user.Personnel.Acces_Direction and not user.Personnel.Est_PP and rec.Mode == "GLOBAL"`: +R-U-C-D.
   - Everyone Else : -R-U-C-D.
   La dernière règle doit rester un refus, même si la table est technique. Le propriétaire voit les deux lignes, PP actif uniquement PP (y compris direction également PP), direction active non PP uniquement GLOBAL, autres aucune table. Pas d'accès supplémentaire aux données métier. Vérifier la visibilité réelle de la page pour chaque profil, et celle des autres pages restées verrouillées.
4. Associer de nouveau la colonne Stage de ma classe au widget ; maintenir le niveau d'accès full déjà configuré dans dev3 (la preview continue à fonctionner en read table avec priorité globale si le contexte n'est pas accessible). L'appel Grist lit uniquement la table technique dédiée et n'accède à aucune identité, aucun LinkKey ni aucune autre table. Une réponse contenant les deux modes est globale ; seule une réponse valide contenant uniquement PP active le signal positif. Table absente, résultat censuré, erreur ou délai dépassé => pas de priorité personnelle. Pas de nouvelle écriture. Ce contexte ne constitue pas un contrôle d'autorisation d'écriture. La preuve réelle des ACL/mapping et de la page demeure une qualification opérateur, avant reproduction en production.

Tests ciblés : rôle GLOBAL propriétaire sans faux marquage, contexte PP et censure, absence/mauvais format/timeout, ancien résultat PP ignoré lors d'un nouvel instantané, aucun appel de lecture des tables métier supplémentaires.

## Incrément 4 — investigation adaptative bornée, questions et renseignements juridiques

**Aucun changement de schéma, ACL ou mapping en plus de l'incrément 3 corrigé.** Dev3 a été consulté en lecture seule : nouveau widget masqué 119 sur Verrou_assistant_structures, 69 supprimé de la page, Mode GLOBAL/PP présents, mapping Stage_de_ma_classe et règles natives cohérentes. Gia observe les règles enregistrées, non leur application effective ; Emmanuel a validé le fonctionnement en session réelle.

### Stratégie implémentée
- Ordonnanceur unique : phase initiale Géoplateforme et Annuaire au maximum en parallèle, un seul enchaînement Annuaire à la fois, au maximum **3 requêtes Annuaire distinctes par génération**, 12 s cumulées (paramètres prudents à calibrer, pas un SLA). Annulation et génération conservées, cache mémoire TTL/limite inchangés, pas de relance infinie. Aucune relance ni élargissement si la source est momentanément indisponible.
- Recherche par SIRET/SIREN exact : si elle réussit sans observation active, question explicite « rechercher par nom ? », sans écraser l'immatriculation. Aucune recherche par nom automatique substituée. Avec nom et code postal connu : recherche CP, puis département, puis nationale si les indices nom/localité restent insuffisants. Sans CP : départements préférés puis nationale si nécessaire. Une piste lexicalement pertinente dans le contexte connu suffit pour interrompre l'élargissement, **pas** pour confirmer une identité. En recherche départementale, deux codes postaux différents de pistes lexicalement pertinentes entraînent une question avant la recherche nationale. Les critères lexicaux directs ne sont pas un score global ni une preuve.
- Progression : résultats accumulés, affichage des zones explorées et état de l'élargissement ; erreur tardive laisse disponibles les premières observations. Le même SIRET à deux adresses différentes n'est pas fusionné. Les chemins anciens de l'Annuaire conservent leurs comportements par défaut ; l'option preserveSiteVariants ne s'applique qu'au nouvel appel.
- Si plusieurs localités sont pertinentes et le code postal manque ou paraît contradictoire, proposer les codes issus des observations et un code postal libre (5 chiffres), ou « Je ne sais pas ». Une réponse oriente une nouvelle génération sans changer la fiche ; une question ignorée ne revient pas à contexte égal. Aucun envoi de données personnelles ; seuls nom, adresse, immatriculation ou code postal de structure sont utilisés. Si plusieurs lieux partagent un même CP, le professeur les examine plutôt qu'une question inutile. Le bouton « Élargir à la France entière » permet d'investiguer volontairement au-delà des premiers résultats utiles.
- Si l'enseignant identifie le lieu physique à partir d'une observation Annuaire avec adresse, il peut retenir séparément la raison sociale et le SIRET dans le brouillon (ancienne valeur affichée, provenance Annuaire, convention 3-3-3-5). Ne pas retenir automatiquement le nom d'usage, l'adresse, les contacts ou GPS. La déclaration humaine rend la proposition exploitable dans le brouillon, pas une certification administrative, validation ou fusion. Aucune commande native d'écriture.

### Contrôles dans Grist
1. Ouvrir une structure à vérifier avec un code postal erroné, un nom difficile ou sans code postal. Suivre les zones explorées, vérifier qu'un élargissement n'efface pas les premières pistes.
2. Essayer un nom ambigu sans code postal ; si les résultats offrent plusieurs codes ou sont insuffisants, répondre avec une proposition ou un autre code postal. Vérifier que le texte de la fiche/brouillon n'est pas modifié par la réponse. Essayer « Je ne sais pas » et relancer sans modifier la recherche : ne pas redemander la même question.
3. Vérifier une fiche dont l'immatriculation ne retourne pas d'établissement actif ; choisir la recherche par nom s'il y a une question. L'identifiant initial est conservé jusqu'à une correction explicite.
4. Si une observation Annuaire correspond réellement au lieu, retenir individuellement la raison sociale/SIRET et vérifier le brouillon/l'origine, puis abandonner ; données Grist inchangées.
5. Modifier le nom/l'adresse durant l'élargissement ; les résultats obsolètes doivent disparaître, sans écrasement par une réponse tardive.

Le moteur est encore un sous-ensemble de la conception : aucune exploration sectorielle ou de variantes avancées, pas de calcul de partition sur d'autres incertitudes, pas de qualification statistique des critères, pas encore de carte ni de mécanisme de sauvegarde conditionnelle. Tests automatisés ciblés (DOM et réseau simulés), pas d'attestation de réussite des sources réelles.
