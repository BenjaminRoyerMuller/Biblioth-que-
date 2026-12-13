# Mise à jour v4.3 : tes deux bibliothèques (5 minutes, sur ordinateur, avant d'aller à Levallois)

## Ce qui change
- **Scanner des livres** (nouveau bouton en haut de la Bibliothèque, à gauche de la valise) :
  - **Inventaire** : vise les codes-barres les uns après les autres, la caméra les lit toute seule et bipe à chaque livre. Choisis le lieu (Strasbourg ou Levallois) en bas. À la fin, tu vérifies la liste, tu peux donner un emplacement à tout le lot (« salon, étagère 3 »), puis « Ajouter ». Si tu fermes en route, la liste est gardée.
  - **En librairie** : scanne un livre, l'appli dit si tu l'as déjà et où, s'il est dans tes envies, ou quel tome c'est dans une série que tu as (« C'est le suivant », « Il te manque »). Aussi depuis l'onglet Envies.
- **Valise** (icône de valise) : choisis le sens du trajet, touche les livres à emporter (ce qui dort non lu de l'autre côté est proposé). À l'arrivée, « Je suis à … : ranger les livres » change leur lieu d'un coup.
- **Séries** : dans la page d'une série, indique si elle est en cours ou terminée et combien de tomes sont parus. La pile affiche « 5/7 », et l'appli ne propose plus de tomes qui n'existent pas (pour Révolution : 2 tomes parus).
- **Fiche d'un livre** : emplacement précis, édition (collector, signé, tirage de tête), bouton « Toute la série » et les autres livres du même auteur que tu as.
- **Hors ligne** : les couvertures sont gardées sur le téléphone, même sans réseau en librairie.
- **Réglages** (roue dentée dans Bilan) : lieu par défaut, sauvegarde en tableau (CSV) ou copie complète, version.
- Recherche plus fluide, qui trouve aussi tes envies et les emplacements.

## 1. Mettre à jour le script (indispensable pour l'emplacement, l'édition et les séries)
1. Ouvre ton projet sur script.google.com (sur iPhone : Safari > aA > Site pour ordinateur).
2. Ouvre **Code.gs** : tout sélectionner, effacer, coller le contenu de `apps-script/Code.gs` (ce dépôt). Disquette pour enregistrer.
3. **Déployer > Gérer les déploiements** > choisis le déploiement de la v4 (accès « Tout le monde ») > **crayon** > Version : **Nouvelle version** > **Déployer**. Le lien ne change pas.

Deux colonnes apparaissent toutes seules dans ton Sheet : `emplacement` et `edition`. Tant que le script n'est pas à jour, l'appli affiche un bandeau « Mets à jour le script Google » et garde les séries sur le téléphone.

## 2. Sur l'iPhone
Ferme complètement l'appli (balayer vers le haut) puis rouvre-la. La première fois que tu scannes, accepte l'accès à la caméra.

## Pour un scan rapide
Code-barres à 10 ou 15 cm, bien éclairé, dans le cadre. Pas besoin de toucher l'écran entre deux livres. Les très vieux albums sans code-barres s'ajoutent avec le bouton +.
