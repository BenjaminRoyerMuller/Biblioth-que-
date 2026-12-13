# Mise à jour v4.5 : tes filtres (5 minutes, sur ordinateur)

## Ce qui change
- **Étiquettes = tes filtres.** Sous Tous / Strasbourg / Levallois, une rangée de puces : tes étiquettes (Collection Signé, Label 619, Jeunesse, Classiques…) puis les types (BD, Manga, Comics, Livre). Touche une puce pour filtrer, touche-en plusieurs pour combiner (« Levallois + Manga », « Classiques + Strasbourg »). La croix enlève tout. Ça marche aussi en vue tranches et avec le tri par emplacement.
- **Créer un filtre** : puce « + Étiquette » > tape un nom > coche les livres (une série se coche d'un coup, recherche en haut). Un livre peut avoir plusieurs étiquettes.
- **Repérés pour toi** : la première fois, l'appli te propose déjà Collection Signé (Le Lombard), Label 619, Jeunesse (tes 17 livres d'enfance de Levallois) et Classiques. Rien n'est posé sans toi : tu ouvres, tu décoches ce qui ne va pas, tu enregistres. Elle repère aussi les mangas rangés en BD (Urasawa, Taniguchi, Miura…) pour les passer en type Manga.
- **Dans la fiche d'un livre** : ses étiquettes sous le titre. « Modifier » pour en ajouter ou en créer une ; « Appliquer à toute la série » ; touche une étiquette pour voir tous les livres qui l'ont.
- **Achat détaillé** : dans la fiche, la ligne Achat ouvre un petit panneau : où (tes librairies sont proposées), quand, prix, ou « Offert » et par qui.
- **Bilan** : une section **Records** (plus longue série, lu le plus vite, plus longue lecture, jours de lecture d'affilée, meilleur mois, le plus relu, coups de cœur, et « il y a un an, tu finissais… ») et **Achats de l'année** (nombre, dépense, cadeaux, tes librairies).

## 1. Mettre à jour le script (indispensable pour garder les étiquettes dans ton Sheet)
1. Sur ton ordinateur, ouvre https://github.com/BenjaminRoyerMuller/Biblioth-que-/blob/main/apps-script/Code.gs puis clique sur l'icône **Copier** (deux carrés, en haut à droite du code).
2. Ouvre ton projet sur script.google.com (sur iPhone : Safari > aA > Site pour ordinateur).
3. Ouvre **Code.gs** : Ctrl+A (tout sélectionner), Suppr, Ctrl+V. Clique sur la **disquette** pour enregistrer.
4. **Déployer > Gérer les déploiements** > choisis le déploiement de la v4 (accès « Tout le monde ») > **crayon** > Version : **Nouvelle version** > **Déployer**. Le lien ne change pas.

Une colonne `etiquettes` apparaît toute seule à droite de ton Sheet (« Label 619, Jeunesse »). Tu peux aussi la remplir à la main dans le Sheet, en séparant par des virgules.

Si tu crées des étiquettes avant d'avoir mis le script à jour, pas de souci : elles sont gardées sur le téléphone (bandeau « Mets à jour le script Google ») et partent dans le Sheet dès que le script est à jour.

## 2. Sur l'iPhone
Ferme complètement l'appli (balayer vers le haut) puis rouvre-la. Dans Bilan > roue dentée, la ligne Version doit indiquer « Appli 4.5.0 » et « Script Google : version 4.5, à jour ».

## 3. Premier tour (2 minutes)
Bibliothèque > puce **+ Créer un filtre** (ou **+ Étiquette**) > ouvre chaque ligne de « Repérés pour toi », vérifie, **Enregistrer**.
