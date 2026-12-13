# Mise à jour v4.1 : des couvertures propres (5 minutes, sur ordinateur de préférence)

## Ce qui change
- **Écran « Couvertures »** (bandeau en haut de la Bibliothèque) : où en sont tes couvertures (propres, à vérifier, anciennes photos, manquantes).
- **Recherche automatique** : un bouton cherche une couverture pour chaque livre qui n'en a pas (Google Books, Open Library, Amazon par ISBN) et garde la plus sûre.
- **Tri livre par livre** : pour chaque couverture douteuse, tu gardes l'actuelle, tu prends une meilleure (les images HD sont marquées), tu scannes le livre ou tu importes un fichier.
- **Scanner** : la caméra trouve les 4 bords du livre en direct et déclenche toute seule quand c'est stable. Tu peux ajuster les coins (avec une loupe), puis l'appli redresse la perspective et corrige la lumière. Bouton « Brute » si tu préfères sans retouche.
- **Importer une image ou un PDF** : depuis le tri, depuis « Changer la couverture » ou depuis le scanner.
- **Nouveau livre** : bouton « Scanner la couverture » au moment de l'ajout.
- Les scans sont rangés **en haute qualité dans ton Google Drive** (dossier « Ma bibliothèque · couvertures »). Sans l'étape 1 ci-dessous, ils marchent quand même, en qualité réduite, dans le Sheet.

## 1. Mettre à jour le script (pour les scans en haute qualité)
1. Ouvre ton projet sur script.google.com (sur iPhone : Safari > aA > Site pour ordinateur).
2. Ouvre **Code.gs** : tout sélectionner, effacer, coller le contenu de `apps-script/Code.gs` (ce dépôt). Disquette pour enregistrer.
3. Dans la liste à côté de « Débogage », choisis **autoriserDrive**, puis **▷ Exécuter**. Google demande l'accès à ton Drive : accepte (c'est ton propre script).
4. **Déployer > Gérer les déploiements** > choisis le déploiement de la v4 (accès « Tout le monde ») > **crayon** > Version : **Nouvelle version** > **Déployer**. Le lien ne change pas, rien à refaire sur l'iPhone.

## 2. Sur l'iPhone
Ferme complètement l'appli (balayer vers le haut) puis rouvre-la : la v4.1 se charge toute seule. La première fois que tu scannes, accepte l'accès à la caméra.

## Pour un scan net
Livre à plat sur un fond uni plus sombre que lui, près d'une fenêtre, sans flash, téléphone bien au-dessus.
