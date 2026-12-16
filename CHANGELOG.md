# Changelog

Format inspire de Keep a Changelog. Versions gerees avec SemVer.

## 1.5.0

### Ajouts

- Commande run: executer un snippet directement dans le shell du systeme, avec --dry-run pour voir la commande resolue, --shell pour choisir l interpreteur et --no-track pour ne pas compter l usage.
- Detection des commandes dangereuses (rm -rf racine, force push, reset --hard, drop table, mkfs, fork bomb...) avec refus par defaut et raisons explicitees en francais.
- Le code de sortie de la commande est propage pour permettre l usage dans des scripts.

## 1.4.0

### Ajouts

- Commande export-postman: exporter les snippets curl en collection Postman v2.1, avec regroupement en dossiers par tag metier (--flat pour desactiver, --tag pour filtrer, -n pour nommer).
- Aller-retour complet: une collection importee puis reexportee conserve methode, url, en-tetes, parametres de requete et corps.
- Les snippets qui ne sont pas des commandes curl sont ignores et signales, sans faire echouer l export.

## 1.3.0

### Ajouts

- Commande import-postman: importer une collection Postman (v2 et v2.1) en snippets curl, avec les dossiers transformes en titres et en tags.
- Les requetes sont converties en commandes curl reutilisables (methode, en-tetes actifs, corps brut), et non stockees en JSON opaque.
- Titre, methodes, en-tetes desactives, urls reconstruites depuis host/path et apostrophes dans les corps sont geres.

## 1.2.0

### Ajouts

- Commande add-curl: coller, lire un fichier ou piper une commande curl cree un snippet avec un titre lisible (methode et chemin), les tags automatiques (curl, api, methode, hote) et le langage bash.
- Le parseur curl gere les quotes, les continuations de ligne, -X/--request, -d/--data, -H/--header, -u/--user et ignore les options sans impact.

## 1.1.0

### Ajouts

- ESLint avec regles typees remplace l ancien pseudo-lint (qui ne faisait que le typecheck), execute en CI et avant publication.
- Le scenario de bout en bout (55 verifications) tourne aussi dans la CI sur Ubuntu et Windows.

### Qualite

- Le presse-papier et l editeur acceptent des dependances injectables, donc la logique de plateforme et les erreurs sont testees.
- Toutes les fonctions de sortie (tableaux, fiches, tags, erreurs) sont couvertes; coverage global porte a environ 89% des lignes.
- Code mort supprime: helper inutilise dans la migration et parametre fantome dans le rendu des listes.

## 1.0.2

### Corrections

- NO_COLOR est desormais respecte: la sortie est en texte simple meme si un terminal est detecte.
- La preference color always (et --color) force les couleurs meme hors terminal, pour les captures et la CI.

### Qualite

- Scenario de bout en bout scripts/scenario.cjs: 55 verifications couvrant ajout, recherche, tags, epingles, export, sync, diagnostic, migration et completions.

## 1.0.1

### Corrections

- Les options --limit, --from, -n et le compteur de recent refusent des valeurs non numeriques au lieu d afficher un resultat vide.
- Un titre vide est signale comme tel, au lieu d accuser a tort un contenu vide.
- Les fichiers absents ou illisibles (import, import-lines, migrate) produisent un message clair au lieu d une erreur ENOENT brute.

## 1.0.0

Premiere version stable. L API du fichier de donnees est figee (schema 1) et la commande migrate garantit les mises a niveau.

### Ajouts

- Commande migrate: repare et met a niveau un store (ids manquants ou dupliques, tags texte, dates invalides, titres multilignes), avec --dry-run.
- Page de presentation publiee via GitHub Pages et workflow de deploiement.
- Paquet npm pret a publier: publishConfig public, fichiers limites au strict necessaire, prepublishOnly qui verifie types, tests et build.

### Corrections

- Les fichiers JSON contenant un BOM UTF-8 (PowerShell, Notepad) sont acceptes au lieu d etre rejetes.
- migrate fonctionne sur les stores des versions precedentes et refuse ceux d une version plus recente.

## 0.9.0

### Ajouts

- Commande browse (alias ui): navigateur interactif pour parcourir les snippets, filtrer en tapant, previsualiser, copier, utiliser ou editer sans retaper les ids.

## 0.8.0

### Ajouts

- Commande similar: detecte les contenus quasi identiques avec un seuil de ressemblance (distance d edition).
- Commande import-lines: importe un snippet par ligne depuis un fichier texte de commandes, avec --dry-run, --tag et --lang.
- Option --copy sur show, avec --no-track pour ne pas incrementer le compteur d utilisation.

## 0.7.0

### Ajouts

- Recherche par expression reguliere avec --regex, et option --case-sensitive pour exiger la casse.
- Export et import au format CSV (colonnes title, content, tags, language, description), compatible tableur.
- Filtres --tag, --lang et --since sur recent et stats.
- stats affiche le nombre d utilisations totales et les tags les plus utilises.

## 0.6.0

### Ajouts

- Filtre --since sur list: durees en m, h, d ou w appliquees a la date de modification.
- Export partiel: export accepte --tag, --lang et --since pour ne sauvegarder qu une partie du store.
- Commande history: historique git du store apres deugal sync, avec limite et sortie JSON.
- Commande doctor: diagnostic du node, du dossier de donnees, du store, des sauvegardes, de la config et du depot git.

### Corrections

- Le test de push vers un remote inexistant n attend plus de reponse reseau et ne depasse plus le delai.

## 0.5.0

### Ajouts

- Commande sync: le store est versionne dans un depot git local du dossier de donnees, avec remote optionnel et push.
- Commande dedupe (avec --dry-run): supprime les doublons de contenu en gardant le plus utilise.
- Cle de config color (auto, always, never) qui complete l option --no-color.

### Corrections

- Les titres sont reduits a une seule ligne propre a l ajout comme a la modification.

## 0.4.0

### Ajouts

- Recherche floue sur les tags en sous-sequence (3 caracteres minimum).
- Suppression de plusieurs snippets en une commande avec rapport d'echecs detaille.
- Filtre --lang sur list.
- Commande recover pour lister et restaurer les sauvegardes .bak.
- Commande tag rename pour renommer un tag sur tous les snippets.
- Fichier de config avec preferences editor, sort, limit et sous-commandes config set/reset.
- Script de completion pour bash, zsh et powershell via completions, alimente par candidates.

### Technique

- readStdin Reinement: lecture par evenements avec periode de grace, sans doublons.

## 0.3.0

### Ajouts

- Option --no-color et couche couleur refactorree (honore NO_COLOR et FORCE_COLOR).
- Commande recent avec tri par date de creation.
- Commandes pin et unpin, snippets epingules en tete des listes.
- export - vers stdout et import - depuis l'entree pipee.
- Rotation automatique de trois sauvegardes du fichier de donnees.
- Filtre --tag sur search. Coverage vitest avec seuils en CI.

## 0.2.0

### Ajouts

- Recherche floue sur les titres en sous-sequence.
- Commande related: snippets partageant des tags avec un snippet donne.
- Alias find pour search.

## 0.1.0

### Ajouts

- Premiere version: add, list, search, show, use, edit, rm, tag, tags, export, import, stats, config.
- Stockage local JSON atomique dans DEUGAL_HOME ou ~/.deugal.
- Tests vitest et CI GitHub Actions multi-OS.
