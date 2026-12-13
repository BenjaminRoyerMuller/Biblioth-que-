# Installer la v4 (environ 10 minutes, sur ordinateur de préférence)

Tes livres ne bougent pas : la v4 lit le même Google Sheet. L'ancienne appli continue de marcher tant que tu ne touches pas à son déploiement.

## 1. Mettre à jour le script
1. Ouvre ton projet sur script.google.com (sur iPhone : Safari > aA > Site pour ordinateur).
2. Ouvre **Code.gs** : tout sélectionner, effacer, coller le contenu de `apps-script/Code.gs` (ce dépôt). Disquette pour enregistrer.
3. Dans la liste à côté de « Débogage », choisis **creerCle**, puis **▷ Exécuter**. Accepte les autorisations si Google les demande.

## 2. Créer le lien pour l'appli
1. **Déployer > Nouveau déploiement** (pas « Gérer les déploiements » : on garde l'ancien tel quel).
2. Roue dentée > **Application Web**. Exécuter en tant que : **Moi**. Qui a accès : **Tout le monde**. **Déployer**.
3. Copie l'**URL de l'application Web** (elle finit par `/exec`) et colle-la en haut de Code.gs, entre les guillemets de `ADRESSE_APPLI`. Enregistre.
4. Choisis **lienDeConnexion** dans la liste, puis **▷ Exécuter**. Le journal affiche un lien qui commence par `https://benjaminroyermuller.github.io/…#connexion=`.
5. Envoie-toi ce lien (Notes, mail à toi-même). Ne le partage avec personne : il donne accès à ta bibliothèque.

## 3. Installer sur l'iPhone
1. Ouvre le lien dans **Safari**. L'appli se connecte et affiche tes étagères.
2. Bouton **Partager** > **Sur l'écran d'accueil** > **Ajouter**.
3. Ouvre désormais l'appli depuis cette icône. Fais pareil sur l'ordinateur si tu veux (Chrome : icône d'installation dans la barre d'adresse).

## En cas de problème
- « Clé refusée » : réexécute **lienDeConnexion** et rouvre le nouveau lien.
- Si le lien a fuité : exécute **changerCle**, puis rouvre le nouveau lien sur chaque appareil.
- Pour revenir à l'ancienne appli : son lien n'a pas changé.
