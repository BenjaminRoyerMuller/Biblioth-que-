/**
 * Ma bibliothèque v4 : le Google Sheet sert de base de données à l'appli web.
 * Ce script ne fait plus que lire et écrire dans l'onglet « Livres », protégé par une clé secrète.
 *
 * v4.5 : une colonne en plus (etiquettes : « Label 619, Jeunesse »). Après avoir collé ce fichier :
 * Déployer > Gérer les déploiements > crayon > Version : Nouvelle version > Déployer (le lien ne change pas).
 *
 * v4.3 : deux colonnes en plus (emplacement, edition) et le statut des séries. Après avoir collé ce fichier :
 * Déployer > Gérer les déploiements > crayon > Version : Nouvelle version > Déployer (le lien ne change pas).
 *
 * v4.1 : les couvertures scannées sont rangées en haute qualité dans un dossier de ton Google Drive
 * (« Ma bibliothèque · couvertures »). Après avoir collé ce fichier : exécuter autoriserDrive une fois,
 * puis Gérer les déploiements > crayon > Version : Nouvelle version > Déployer (le lien ne change pas).
 *
 * Installation : voir INSTALLATION-v4.md. En bref :
 *   1. Coller ce fichier à la place de Code.gs, enregistrer.
 *   2. Exécuter creerCle (une fois).
 *   3. Déployer > Nouveau déploiement > Application Web, exécuter en tant que « Moi », accès « Tout le monde ».
 *   4. Exécuter lienDeConnexion et ouvrir le lien affiché dans le journal, sur l'iPhone.
 */

const SHEET = 'Livres';
// Les 14 premières colonnes sont celles de la v3 (inchangées) ; la v4 ajoute les suivantes.
const COLS = ['id', 'titre', 'tome', 'auteur', 'type', 'lieu', 'statut', 'couverture', 'ajoute_le', 'note', 'isbn', 'verifie', 'lecture', 'etoiles',
  'lectures', 'phrase', 'achat', 'modifie_le',
  // v4.3
  'emplacement', 'edition',
  // v4.5
  'etiquettes'];
const VERSION = '4.5';
const SITE = 'https://benjaminroyermuller.github.io/Biblioth-que-/';

/* ---------- API ---------- */

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (!p.k) return HtmlService.createHtmlOutput('<p style="font:16px system-ui;padding:24px">Ma bibliothèque v4 : ouvre l\'appli depuis ton écran d\'accueil.</p>');
  return api_(p.k, p.a || 'data', p.args ? JSON.parse(p.args) : []);
}

function doPost(e) {
  let body = {};
  try { body = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'Requête illisible' }); }
  return api_(body.k, body.a, body.args || []);
}

function api_(key, action, args) {
  const real = PropertiesService.getScriptProperties().getProperty('API_KEY');
  if (!real || key !== real) return json_({ ok: false, error: 'Clé refusée' });
  const fns = { data: getData, add: addBook, update: updateBook, remove: deleteBook, restore: restoreBook,
                search: searchCovers, isbn: lookupIsbn, ignore: ignoreSuggestion, batch: batch_, upload: uploadCover, series: setSeries };
  if (!fns[action]) return json_({ ok: false, error: 'Action inconnue : ' + action });
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    return json_({ ok: true, result: fns[action].apply(null, args) });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/** Plusieurs modifications d'un coup (envoyées par l'appli après une coupure de réseau). */
function batch_(ops) {
  return (ops || []).map(op => {
    try {
      if (op.a === 'add') return addBook(op.args[0]);
      if (op.a === 'update') return updateBook(op.args[0], op.args[1]);
      if (op.a === 'remove') return deleteBook(op.args[0]);
      if (op.a === 'restore') return restoreBook(op.args[0]);
      return null;
    } catch (e) { return { error: String(e.message || e) }; }
  });
}

/* ---------- Installation ---------- */

/** À exécuter une fois : crée la clé secrète. */
function creerCle() {
  const props = PropertiesService.getScriptProperties();
  let k = props.getProperty('API_KEY');
  if (!k) { k = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 8); props.setProperty('API_KEY', k); }
  sheet_();
  Logger.log('Clé prête. Déploie maintenant l\'application Web (accès : Tout le monde), puis exécute lienDeConnexion.');
}

/** À exécuter après le déploiement : affiche le lien à ouvrir sur l'iPhone. */
/** v4.1, à exécuter une fois : autorise le rangement des couvertures scannées dans ton Drive. */
function autoriserDrive() {
  const f = coverFolder_();
  Logger.log('C\'est bon : les couvertures scannées iront dans le dossier « ' + f.getName() + ' » de ton Drive. ' +
    'Fais maintenant Déployer > Gérer les déploiements > crayon > Version : Nouvelle version > Déployer.');
}

function lienDeConnexion() {
  const k = PropertiesService.getScriptProperties().getProperty('API_KEY');
  if (!k) throw new Error('Exécute d\'abord creerCle.');
  const url = ScriptApp.getService().getUrl();
  if (!url) throw new Error('Déploie d\'abord l\'application Web.');
  const code = Utilities.base64EncodeWebSafe(url + '|' + k);
  Logger.log('Ouvre ce lien sur ton iPhone (et sur ton ordinateur) :\n' + SITE + '#connexion=' + code +
    '\n\nNe le partage avec personne : il donne accès à ta bibliothèque.');
}

/** Change la clé (si le lien a fuité). Il faudra rouvrir le nouveau lien sur chaque appareil. */
function changerCle() {
  PropertiesService.getScriptProperties().deleteProperty('API_KEY');
  creerCle();
  lienDeConnexion();
}

/* ---------- Données ---------- */

function sheet_() {
  const props = PropertiesService.getScriptProperties();
  let id = props.getProperty('SHEET_ID'), ss;
  if (id) ss = SpreadsheetApp.openById(id);
  else { ss = SpreadsheetApp.getActiveSpreadsheet(); props.setProperty('SHEET_ID', ss.getId()); }
  let sh = ss.getSheetByName(SHEET);
  if (!sh) { sh = ss.insertSheet(SHEET); sh.setFrozenRows(1); }
  const head = sh.getRange(1, 1, 1, COLS.length).getValues()[0];
  if (head.join('|') !== COLS.join('|')) sh.getRange(1, 1, 1, COLS.length).setValues([COLS]).setFontWeight('bold');
  tomeTexte_(sh);
  return sh;
}

// La colonne « tome » est du texte : sinon Google Sheets transforme « 2.1 » en date (2 janvier)
// et l'appli croyait que la série avait des centaines de tomes. Répare aussi les tomes déjà abîmés.
function tomeTexte_(sh) {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('TOME_TEXTE') === '1') return;
  const col = COLS.indexOf('tome') + 1, n = sh.getLastRow() - 1;
  const rg = sh.getRange(2, col, Math.max(sh.getMaxRows() - 1, 1), 1);
  const vals = n > 0 ? sh.getRange(2, col, n, 1).getValues() : [];
  rg.setNumberFormat('@');
  if (n > 0) sh.getRange(2, col, n, 1).setValues(vals.map(r => [tomeStr_(r[0])]));
  props.setProperty('TOME_TEXTE', '1');
}

function tomeStr_(v) {
  return v instanceof Date ? Utilities.formatDate(v, 'Europe/Paris', 'd.M') : String(v);
}

function now_() { return Utilities.formatDate(new Date(), 'Europe/Paris', "yyyy-MM-dd'T'HH:mm:ss"); }

function rows_(sh) {
  const n = sh.getLastRow() - 1;
  return n < 1 ? [] : sh.getRange(2, 1, n, COLS.length).getValues();
}

function toBook_(r) {
  const o = {};
  COLS.forEach((c, i) => o[c] = c === 'tome' ? tomeStr_(r[i]) : r[i] instanceof Date ? Utilities.formatDate(r[i], 'Europe/Paris', 'yyyy-MM-dd') : String(r[i]));
  return o;
}

function getBooks() {
  return rows_(sheet_()).filter(r => r[0]).map(toBook_);
}

function getData() {
  const props = PropertiesService.getScriptProperties();
  return { books: getBooks(), ignored: JSON.parse(props.getProperty('IGNORED') || '[]'),
           series: JSON.parse(props.getProperty('SERIES') || '{}'), v: VERSION, at: now_() };
}

function clean_(k, v) {
  v = v == null ? '' : String(v);
  if (k === 'couverture') {
    if (v.length > 49000) throw new Error('Photo trop lourde');
    if (v && v !== 'aucune' && !/^(https:\/\/|data:image\/(jpeg|png|webp);base64,)/.test(v)) throw new Error('Couverture invalide');
  }
  return v.slice(0, 49500);
}

function addBook(b) {
  const sh = sheet_();
  const row = {};
  COLS.forEach(c => row[c] = clean_(c, b[c]));
  row.id = row.id || Utilities.getUuid().slice(0, 8);
  row.type = row.type || 'BD';
  row.statut = row.statut || 'possede';
  row.ajoute_le = row.ajoute_le || Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd');
  row.modifie_le = now_();
  if (rows_(sh).some(r => String(r[0]) === row.id)) return updateBook(row.id, b);
  sh.appendRow(COLS.map(c => row[c]));
  return row;
}

function updateBook(id, fields) {
  const sh = sheet_();
  const rows = rows_(sh);
  const i = rows.findIndex(r => String(r[0]) === String(id));
  if (i < 0) throw new Error('Livre introuvable');
  const r = rows[i].slice();
  Object.keys(fields || {}).forEach(k => { const c = COLS.indexOf(k); if (c > 0) r[c] = clean_(k, fields[k]); });
  r[COLS.indexOf('modifie_le')] = now_();
  sh.getRange(i + 2, 1, 1, COLS.length).setValues([r]);
  return toBook_(r);
}

/** Supprime un livre ; renvoie sa ligne pour pouvoir l'annuler. */
function deleteBook(id) {
  const sh = sheet_();
  const rows = rows_(sh);
  const i = rows.findIndex(r => String(r[0]) === String(id));
  if (i < 0) return null;
  const b = toBook_(rows[i]);
  sh.deleteRow(i + 2);
  return b;
}

function restoreBook(b) { return addBook(b); }

function ignoreSuggestion(key) {
  const props = PropertiesService.getScriptProperties();
  const list = JSON.parse(props.getProperty('IGNORED') || '[]');
  if (list.indexOf(key) < 0) list.push(key);
  props.setProperty('IGNORED', JSON.stringify(list.slice(-300)));
  return list;
}

/** v4.3 : ce que tu sais d'une série (en cours ou terminée, nombre de tomes parus). */
function setSeries(key, info) {
  const props = PropertiesService.getScriptProperties();
  const all = JSON.parse(props.getProperty('SERIES') || '{}');
  if (!info || (!info.s && !info.n)) delete all[key];
  else all[String(key).slice(0, 120)] = { s: info.s === 'finie' ? 'finie' : info.s === 'encours' ? 'encours' : '', n: Math.max(0, Math.min(999, +info.n || 0)) };
  props.setProperty('SERIES', JSON.stringify(all));
  return all;
}

/* ---------- Couvertures (secours si le téléphone n'arrive pas à chercher lui-même) ---------- */

function fetchJson_(url) {
  try {
    const r = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    return r.getResponseCode() === 200 ? JSON.parse(r.getContentText()) : null;
  } catch (e) { return null; }
}

function searchCovers(query) {
  query = String(query || '').trim();
  if (!query) return [];
  const out = [], seen = {};
  const push = o => { if (o.couverture && !seen[o.couverture]) { seen[o.couverture] = 1; out.push(o); } };
  const key = PropertiesService.getScriptProperties().getProperty('GOOGLE_BOOKS_KEY');
  const isbn = query.replace(/[-\s]/g, ''), isIsbn = /^(\d{9}[\dXx]|\d{13})$/.test(isbn);
  const g = fetchJson_('https://www.googleapis.com/books/v1/volumes?maxResults=20&printType=books&q=' +
    encodeURIComponent(isIsbn ? 'isbn:' + isbn : query) + (key ? '&key=' + key : ''));
  ((g && g.items) || []).forEach(it => {
    const v = it.volumeInfo || {}, img = v.imageLinks && (v.imageLinks.thumbnail || v.imageLinks.smallThumbnail);
    if (img) push({ titre: v.title + (v.subtitle ? ' : ' + v.subtitle : ''), auteur: (v.authors || []).join(', '),
      couverture: img.replace('http:', 'https:').replace('&edge=curl', ''), isbn: isbnOf_(v), source: 'Google Books' });
  });
  const ol = fetchJson_('https://openlibrary.org/search.json?limit=15&fields=title,author_name,cover_i&' +
    (isIsbn ? 'isbn=' + isbn : 'q=' + encodeURIComponent(query)));
  ((ol && ol.docs) || []).forEach(d => {
    if (d.cover_i) push({ titre: d.title, auteur: (d.author_name || []).join(', '),
      couverture: 'https://covers.openlibrary.org/b/id/' + d.cover_i + '-M.jpg', isbn: '', source: 'Open Library' });
  });
  return out.slice(0, 24);
}

function isbnOf_(v) {
  const ids = v.industryIdentifiers || [];
  const x = ids.find(i => i.type === 'ISBN_13') || ids.find(i => i.type === 'ISBN_10');
  return x ? x.identifier : '';
}

function lookupIsbn(isbn) {
  isbn = String(isbn || '').replace(/[^0-9Xx]/g, '');
  const res = searchCovers(isbn);
  return { isbn: isbn, titre: res[0] ? res[0].titre : '', auteur: res[0] ? res[0].auteur : '', couvertures: res };
}

/* ---------- Couvertures scannées : rangées dans Google Drive ---------- */

function coverFolder_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('COVER_FOLDER');
  if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  const f = DriveApp.createFolder('Ma bibliothèque · couvertures');
  props.setProperty('COVER_FOLDER', f.getId());
  return f;
}

/** Reçoit une image JPEG (base64), la range dans le dossier et la rend lisible par lien. */
function uploadCover(b64, name) {
  if (!b64 || b64.length > 8000000) throw new Error('Image invalide');
  const blob = Utilities.newBlob(Utilities.base64Decode(b64), 'image/jpeg', String(name || 'couverture').replace(/[\\/:*?"<>|]/g, ' ').slice(0, 80) + '.jpg');
  const file = coverFolder_().createFile(blob);
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}
  return { id: file.getId() };
}
