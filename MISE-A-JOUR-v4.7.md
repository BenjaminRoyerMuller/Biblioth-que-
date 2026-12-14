# Mise à jour v4.7 : les disques (2 minutes, rien à faire chez Google)

## Ce qui change
- **Un sélecteur Livres / Disques** en haut de la Bibliothèque. Tes livres ne bougent pas.
- **Le bac.** Tes albums se suivent comme chez le disquaire, rangés par genre puis par artiste, avec un intercalaire à chaque genre. Glisse la pochette vers la gauche pour avancer, vers la droite pour revenir (ou les flèches). Touche la pochette pour ouvrir l'album.
- **Le mur de pochettes.** Le bouton en haut à droite passe du bac au mur, pour tout voir d'un coup.
- **Ajouter un album** : bouton **+** quand tu es dans Disques. Tape le titre ou l'artiste, touche le bon résultat : la pochette, l'année et le genre se remplissent seuls. « Il n'est pas dans la liste » permet de l'ajouter à la main.
- **À écouter** : dans le panneau d'ajout, choisis « À écouter » pour les albums que tu veux découvrir. Ils ont leur propre puce.
- **La fiche d'un album** : touche la pochette, le disque sort. Bouton **Je l'écoute** (un toucher par écoute, l'appli compte), note en demi-étoiles, ta phrase, tes morceaux préférés, le genre, l'année, et le support si tu l'as en CD ou en vinyle.
- **Lien visiteur** : tes disques sont visibles aussi, en lecture seule.

Le Journal, les Envies et le Bilan restent consacrés aux livres pour l'instant. Les écoutes y arriveront dans une prochaine version.

## 1. Vérifier que le script Google est en 4.6
Bilan > roue dentée > Version doit indiquer « Script Google : version 4.6, à jour ». Sinon, suis d'abord [MISE-A-JOUR-v4.6.md](MISE-A-JOUR-v4.6.md) : les disques en ont besoin pour être gardés dans ton Sheet.

## 2. Fusionner
Sur GitHub, ouvre la demande de fusion v4.7 > **Merge pull request** > **Confirm merge**.

## 3. Sur l'iPhone
Ferme complètement l'appli (balayer vers le haut), rouvre-la. Bibliothèque > **Disques** > **Ajouter un premier album**.

## Bon à savoir
- Dans ton Sheet, un album est une ligne comme un livre, avec le type « Album ». Cinq colonnes apparaissent toutes seules à droite au premier ajout : `annee`, `genre`, `format`, `ecoutes`, `morceaux`.
- Les pochettes viennent du catalogue d'Apple (et de MusicBrainz en secours). Si une recherche ne donne rien, ajoute l'artiste, ou passe par « Il n'est pas dans la liste ».
- Le genre proposé est celui du catalogue. Tu peux le changer dans la fiche : c'est lui qui fait les intercalaires du bac.
