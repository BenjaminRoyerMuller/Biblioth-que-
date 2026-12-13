# Ma bibliothèque

Appli web personnelle (à installer sur l'écran d'accueil) pour ma collection de BD et de livres : étagères, wishlist, journal de lecture et bilan.

- L'appli (fichiers à la racine) est publiée par GitHub Pages.
- Les données restent dans mon Google Sheet ; `apps-script/Code.gs` sert de lien, protégé par une clé.
- Installation : voir [INSTALLATION-v4.md](INSTALLATION-v4.md), puis [MISE-A-JOUR-v4.1.md](MISE-A-JOUR-v4.1.md) et [MISE-A-JOUR-v4.3.md](MISE-A-JOUR-v4.3.md) et [MISE-A-JOUR-v4.4.md](MISE-A-JOUR-v4.4.md) (rien à faire côté Google), puis [MISE-A-JOUR-v4.5.md](MISE-A-JOUR-v4.5.md) (étiquettes : recoller Code.gs).
- `isbn.js` : lecteur de codes-barres en direct (inventaire, mode librairie), décodeur EAN-13 maison.
- `scan.js` : scanner de couvertures maison (bords, perspective, lumière). `lib/pdfjs` : lecture des PDF (Mozilla pdf.js, licence Apache 2.0).
