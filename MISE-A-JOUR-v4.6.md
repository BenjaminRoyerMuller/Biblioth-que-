# Mise à jour v4.6 : la dernière fois qu'on touche au script (10 minutes, sur ordinateur)

## Ce qui change
- **Revenir en arrière, partout.** Chaque panneau a sa croix. Sur iPhone, glisse depuis le bord gauche de l'écran pour fermer une fiche, ou tire un panneau vers le bas. Un tome ouvert depuis sa série te ramène à la série (« ‹ La série »).
- **Ta pile à lire.** Dans la fiche d'un livre, bouton « À lire ». La pile s'affiche dans Bibliothèque, juste sous ce que tu lis. Tu changes l'ordre avec les flèches. Un livre commencé quitte la pile tout seul.
- **Un objectif pour l'année.** Bilan > « Un objectif pour 2027 ? » : 12, 24, 36, 52 livres ou le nombre de ton choix. La barre te dit si tu es en avance ou en retard sur ton rythme.
- **Demi-étoiles.** Touche la moitié gauche d'une étoile pour mettre 3,5.
- **Montrer ta bibliothèque.** Réglages > « Envoyer un lien visiteur ». La personne ouvre le lien et voit tes étagères, la vitrine et tes lectures. Elle ne peut rien modifier. Tes notes, tes phrases et tes achats restent privés. « Couper le lien » le désactive.
- **Sauvegardes automatiques.** Une copie complète part dans ton Drive chaque semaine (dossier « Ma bibliothèque · sauvegardes », les 12 dernières sont gardées). « Sauvegarder maintenant » et « Restaurer » sont dans Réglages. Avant chaque restauration, l'état actuel est sauvegardé lui aussi.
- **Couvertures à l'abri.** Un bouton copie dans ton Drive les couvertures trouvées sur internet. Elles ne disparaîtront plus si le site d'origine change.
- **Importer une liste.** Bouton + > « Importer une liste ». Colle une ligne par livre (« Titre ; tome ; auteur »), ou un tableau copié depuis un Sheet. Les doublons sont ignorés.
- **Exporter.** Réglages > Tableau (CSV) ou Copie complète (JSON), sur ton téléphone ou ton ordinateur.
- **Plus jamais de recollage.** Ce script crée lui-même les colonnes dont l'appli a besoin. Les prochaines nouveautés arriveront sans rien faire côté Google.

## 1. Fusionner la mise à jour (1 minute)
Sur GitHub, ouvre la demande de fusion v4.6 > bouton vert **Merge pull request** > **Confirm merge**. L'appli en ligne est mise à jour dans les 2 minutes qui suivent.

## 2. Coller le nouveau script (5 minutes, ordinateur)
1. Ouvre https://github.com/BenjaminRoyerMuller/Biblioth-que-/blob/main/apps-script/Code.gs puis clique sur l'icône **Copier** (deux carrés, en haut à droite du code).
   *Vérifie* : la 5ᵉ ligne du code commence par « v4.6 ». Sinon, recharge la page : la fusion n'est pas encore passée.
2. Ouvre ton projet sur script.google.com (sur iPhone : Safari > aA > Site pour ordinateur).
3. Ouvre **Code.gs** : Ctrl+A (tout sélectionner), Suppr, Ctrl+V.
4. Clique sur la **disquette**. Elle devient grise une fois le fichier enregistré.

## 3. Autoriser ton Drive (1 minute)
1. En haut de l'éditeur, dans la liste des fonctions, choisis **autoriserDrive**, puis **Exécuter**.
2. Si Google demande une autorisation : **Examiner les autorisations** > ton compte > **Paramètres avancés** > **Accéder à … (non sécurisé)** > **Autoriser**. C'est ton propre script, c'est normal.
3. Le journal affiche « C'est bon ». Si tu l'avais déjà fait en v4.1, ça passe directement.

## 4. Publier la nouvelle version (1 minute)
**Déployer > Gérer les déploiements** > choisis le déploiement de la v4 (accès « Tout le monde ») > **crayon** > Version : **Nouvelle version** > **Déployer**. Le lien ne change pas.

## 5. Sur l'iPhone
1. Ferme complètement l'appli (balayer vers le haut), puis rouvre-la.
2. Va dans Bilan > roue dentée > Version. Tu dois lire « Appli 4.6.0 » et « Script Google : version 4.6, à jour ».
3. Le bandeau « Mets à jour le script Google » disparaît. Si tu avais déjà mis des demi-étoiles ou rempli ta pile avant la mise à jour, tout part dans ton Sheet à ce moment-là.

## Si quelque chose cloche
- **Le bandeau reste affiché** : l'étape 4 a été oubliée, ou « Nouvelle version » n'était pas choisie.
- **« Autorisation requise » dans l'appli** : refais l'étape 3, puis l'étape 4.
- **Tu as un doute sur tes données** : Réglages > Sauvegardes > Restaurer la copie d'avant. Rien n'est perdu.
