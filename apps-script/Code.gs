/**
 * Ma bibliothèque v4 : le Google Sheet sert de base de données à l'appli web.
 * Ce script ne fait plus que lire et écrire dans l'onglet « Livres », protégé par une clé secrète.
 *
 * v4.6 : la DERNIÈRE fois qu'il faut recoller ce fichier. Il crée lui-même les nouvelles colonnes que l'appli
 * lui envoie, garde tes réglages (objectif, étiquettes), sauvegarde tout chaque semaine dans ton Drive,
 * met tes couvertures à l'abri dans Drive et gère le lien visiteur (lecture seule). Après l'avoir collé :
 * Déployer > Gérer les déploiements > crayon > Version : Nouvelle version > Déployer (le lien ne change pas).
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
const VERSION = '4.6';
// v4.6 : colonnes stockées en texte (sinon Google Sheets transforme « 2.1 » ou « 3.5 » en date).
const TEXT_COLS = ['tome', 'etoiles', 'pile'];
const BACKUPS_KEPT = 12;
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
  const props = PropertiesService.getScriptProperties();
  const real = props.getProperty('API_KEY'), guest = props.getProperty('GUEST_KEY');
  const isGuest = !!guest && key === guest;
  if (!real || (key !== real && !isGuest)) return json_({ ok: false, error: 'Clé refusée' });
  // Lien visiteur : lecture seule, rien d'autre.
  if (isGuest && action !== 'data') return json_({ ok: false, error: 'Lecture seule' });
  const fns = { data: isGuest ? guestData_ : getData, add: addBook, update: updateBook, remove: deleteBook, restore: restoreBook,
                search: searchCovers, isbn: lookupIsbn, ignore: ignoreSuggestion, batch: batch_, upload: uploadCover, series: setSeries,
                // v4.6
                prefs: setPrefs, backup: backupNow, backups: listBackups, restoreBackup: restoreBackup, keep: keepCover,
                guest: guestLink, guestOff: guestOff };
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
/** À exécuter une fois après avoir collé ce fichier : autorise ton Drive (couvertures et sauvegardes). Sans risque si c'est déjà fait. */
function autoriserDrive() {
  const f = coverFolder_();
  backupFolder_();
  Logger.log('C\'est bon : couvertures dans « ' + f.getName() + ' », sauvegardes dans « Ma bibliothèque · sauvegardes » (ton Drive). ' +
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
  textCols_(sh);
  return sh;
}

/* v4.6 : l'en-tête réel du Sheet (les colonnes de base, puis celles ajoutées par l'appli). */
function head_(sh) {
  const n = Math.max(sh.getLastColumn(), COLS.length);
  const h = sh.getRange(1, 1, 1, n).getValues()[0].map(String);
  while (h.length > COLS.length && !h[h.length - 1]) h.pop();
  return h;
}
/* Ajoute à droite les colonnes que l'appli envoie et que le Sheet n'a pas encore (noms simples seulement). */
function ensureCols_(sh, keys) {
  const h = head_(sh);
  const add = (keys || []).filter(k => /^[a-z][a-z0-9_]{1,24}$/.test(k) && h.indexOf(k) < 0 && k !== 'k' && k !== 'a');
  if (!add.length) return h;
  const start = h.length + 1;
  if (sh.getMaxColumns() < h.length + add.length) sh.insertColumnsAfter(sh.getMaxColumns(), h.length + add.length - sh.getMaxColumns());
  sh.getRange(1, start, 1, add.length).setValues([add]).setFontWeight('bold');
  sh.getRange(2, start, Math.max(sh.getMaxRows() - 1, 1), add.length).setNumberFormat('@');
  return h.concat(add);
}
/* Colonnes en texte, une seule fois par colonne. */
function textCols_(sh) {
  const props = PropertiesService.getScriptProperties();
  const done = JSON.parse(props.getProperty('TEXT_DONE') || '[]'), h = head_(sh);
  TEXT_COLS.forEach(c => {
    const i = h.indexOf(c); if (i < 0 || done.indexOf(c) >= 0) return;
    sh.getRange(2, i + 1, Math.max(sh.getMaxRows() - 1, 1), 1).setNumberFormat('@');
    done.push(c);
  });
  props.setProperty('TEXT_DONE', JSON.stringify(done));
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

function rows_(sh, h) {
  const n = sh.getLastRow() - 1;
  return n < 1 ? [] : sh.getRange(2, 1, n, (h || head_(sh)).length).getValues();
}

function toBook_(r, h) {
  const o = {};
  (h || COLS).forEach((c, i) => { if (c) o[c] = c === 'tome' ? tomeStr_(r[i]) : r[i] instanceof Date ? Utilities.formatDate(r[i], 'Europe/Paris', 'yyyy-MM-dd') : String(r[i] == null ? '' : r[i]); });
  return o;
}

function getBooks() {
  const sh = sheet_(), h = head_(sh);
  return rows_(sh, h).filter(r => r[0]).map(r => toBook_(r, h));
}

function getData() {
  const props = PropertiesService.getScriptProperties();
  autoBackup_();
  return { books: getBooks(), ignored: JSON.parse(props.getProperty('IGNORED') || '[]'),
           series: JSON.parse(props.getProperty('SERIES') || '{}'), prefs: JSON.parse(props.getProperty('PREFS') || '{}'),
           guest: !!props.getProperty('GUEST_KEY'), v: VERSION, at: now_() };
}

/* Lien visiteur : les livres et les séries, sans rien de privé (notes, achats, dédicaces). */
function guestData_() {
  const books = getBooks().map(b => {
    let ded = null; try { const n = JSON.parse(b.note); if (n && n.ded) ded = n.ded; } catch (e) {}
    b.note = ded ? JSON.stringify({ v: 1, t: '', ded: ded }) : '';   // la dédicace reste visible, pas les notes
    b.achat = ''; b.phrase = '';
    return b;
  });
  const props = PropertiesService.getScriptProperties();
  return { books: books, ignored: [], series: JSON.parse(props.getProperty('SERIES') || '{}'), prefs: {}, role: 'guest', v: VERSION, at: now_() };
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
  const h = ensureCols_(sh, Object.keys(b || {}));
  const row = {};
  h.forEach(c => row[c] = clean_(c, b[c]));
  row.id = row.id || Utilities.getUuid().slice(0, 8);
  row.type = row.type || 'BD';
  row.statut = row.statut || 'possede';
  row.ajoute_le = row.ajoute_le || Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd');
  row.modifie_le = now_();
  if (rows_(sh, h).some(r => String(r[0]) === row.id)) return updateBook(row.id, b);
  sh.appendRow(h.map(c => row[c]));
  return row;
}

function updateBook(id, fields) {
  const sh = sheet_();
  const h = ensureCols_(sh, Object.keys(fields || {}));
  const rows = rows_(sh, h);
  const i = rows.findIndex(r => String(r[0]) === String(id));
  if (i < 0) throw new Error('Livre introuvable');
  const r = rows[i].slice();
  Object.keys(fields || {}).forEach(k => { const c = h.indexOf(k); if (c > 0) r[c] = clean_(k, fields[k]); });
  r[h.indexOf('modifie_le')] = now_();
  sh.getRange(i + 2, 1, 1, h.length).setValues([r]);
  return toBook_(r, h);
}

/** Supprime un livre ; renvoie sa ligne pour pouvoir l'annuler. */
function deleteBook(id) {
  const sh = sheet_(), h = head_(sh);
  const rows = rows_(sh, h);
  const i = rows.findIndex(r => String(r[0]) === String(id));
  if (i < 0) return null;
  const b = toBook_(rows[i], h);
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


/* ================= v4.6 ================= */

/** Réglages de l'appli gardés dans le script (objectif de l'année, étiquettes vides…). */
function setPrefs(patch) {
  const props = PropertiesService.getScriptProperties();
  const all = JSON.parse(props.getProperty('PREFS') || '{}');
  Object.keys(patch || {}).forEach(k => { if (patch[k] === null) delete all[k]; else all[String(k).slice(0, 40)] = patch[k]; });
  const txt = JSON.stringify(all);
  if (txt.length > 8000) throw new Error('Réglages trop lourds');
  props.setProperty('PREFS', txt);
  return all;
}

/* ---------- Sauvegardes dans Drive ---------- */
function backupFolder_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('BACKUP_FOLDER');
  if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  const f = DriveApp.createFolder('Ma bibliothèque · sauvegardes');
  props.setProperty('BACKUP_FOLDER', f.getId());
  return f;
}

/** Une copie complète (livres, séries, réglages) en fichier JSON dans le dossier des sauvegardes. */
function backupNow(label) {
  const props = PropertiesService.getScriptProperties();
  const sh = sheet_(), h = head_(sh);
  const books = rows_(sh, h).filter(r => r[0]).map(r => toBook_(r, h));
  const data = { app: 'Ma bibliothèque', v: VERSION, at: now_(), head: h, books: books,
                 series: JSON.parse(props.getProperty('SERIES') || '{}'), prefs: JSON.parse(props.getProperty('PREFS') || '{}'),
                 ignored: JSON.parse(props.getProperty('IGNORED') || '[]') };
  const name = 'Sauvegarde ' + Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd HH-mm') + (label ? ' (' + String(label).slice(0, 40) + ')' : '') + '.json';
  const folder = backupFolder_();
  folder.createFile(name, JSON.stringify(data), 'application/json');
  props.setProperty('LAST_BACKUP', String(Date.now()));
  // On garde les plus récentes.
  const files = []; const it = folder.getFiles(); while (it.hasNext()) files.push(it.next());
  files.sort((a, b) => b.getDateCreated() - a.getDateCreated()).slice(BACKUPS_KEPT).forEach(f => { try { f.setTrashed(true); } catch (e) {} });
  return listBackups();
}

/* Toute seule, une fois par semaine, à l'ouverture de l'appli. */
function autoBackup_() {
  try {
    const last = +PropertiesService.getScriptProperties().getProperty('LAST_BACKUP') || 0;
    if (Date.now() - last > 7 * 864e5) backupNow('auto');
  } catch (e) { /* Drive pas encore autorisé : on réessaiera */ }
}

function listBackups() {
  const out = [], it = backupFolder_().getFiles();
  while (it.hasNext()) { const f = it.next(); out.push({ id: f.getId(), name: f.getName(), at: Utilities.formatDate(f.getDateCreated(), 'Europe/Paris', "yyyy-MM-dd'T'HH:mm"), size: f.getSize() }); }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

/** Remet le Sheet dans l'état d'une sauvegarde (après avoir sauvegardé l'état actuel). */
function restoreBackup(id) {
  const file = DriveApp.getFileById(id);
  const data = JSON.parse(file.getBlob().getDataAsString());
  if (!data || !Array.isArray(data.books)) throw new Error('Sauvegarde illisible');
  backupNow('avant restauration');
  const sh = sheet_();
  const keys = {}; data.books.forEach(b => Object.keys(b).forEach(k => keys[k] = 1));
  const h = ensureCols_(sh, Object.keys(keys));
  const n = sh.getLastRow() - 1;
  if (n > 0) sh.getRange(2, 1, n, h.length).clearContent();
  if (data.books.length) sh.getRange(2, 1, data.books.length, h.length).setValues(data.books.map(b => h.map(c => b[c] == null ? '' : String(b[c]))));
  const props = PropertiesService.getScriptProperties();
  if (data.series) props.setProperty('SERIES', JSON.stringify(data.series));
  if (data.prefs) props.setProperty('PREFS', JSON.stringify(data.prefs));
  if (data.ignored) props.setProperty('IGNORED', JSON.stringify(data.ignored));
  return { books: data.books.length, at: data.at };
}

/* ---------- Couvertures à l'abri ---------- */
/** Recopie une couverture trouvée sur internet dans ton Drive. */
function keepCover(url, name) {
  url = String(url || '');
  if (!/^https:\/\//.test(url)) throw new Error('Adresse invalide');
  const r = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true });
  if (r.getResponseCode() !== 200) throw new Error('Image introuvable (' + r.getResponseCode() + ')');
  const blob = r.getBlob(), type = String(blob.getContentType() || '');
  if (!/^image\//.test(type)) throw new Error('Pas une image');
  const bytes = blob.getBytes().length;
  if (bytes < 1200 || bytes > 6000000) throw new Error('Image vide ou trop lourde');
  blob.setName(String(name || 'couverture').replace(/[\\/:*?"<>|]/g, ' ').slice(0, 80) + (/png/.test(type) ? '.png' : '.jpg'));
  const file = coverFolder_().createFile(blob);
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}
  return { id: file.getId() };
}

/* ---------- Lien visiteur (lecture seule) ---------- */
function guestLink() {
  const props = PropertiesService.getScriptProperties();
  let k = props.getProperty('GUEST_KEY');
  if (!k) { k = 'v' + Utilities.getUuid().replace(/-/g, ''); props.setProperty('GUEST_KEY', k); }
  return { key: k, url: ScriptApp.getService().getUrl() };
}
function guestOff() { PropertiesService.getScriptProperties().deleteProperty('GUEST_KEY'); return { ok: true }; }
