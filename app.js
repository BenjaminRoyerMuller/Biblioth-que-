/* Ma bibliothèque v4 — appli web, données dans le Google Sheet via Apps Script. */
(() => {
'use strict';
const VERSION = '4.7.0';

/* ================= Outils ================= */
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem('bib4.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('bib4.' + k, JSON.stringify(v)); } catch (e) {} }
};
const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(4)), x => x.toString(16).padStart(2, '0')).join('');
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const today = () => ymd(new Date());
const dateOf = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d || 1); };
const addDays = (s, n) => { const d = dateOf(s); d.setDate(d.getDate() + n); return ymd(d); };
const daysBetween = (a, b) => Math.round((dateOf(b) - dateOf(a)) / 864e5);
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const MOISC = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
function fmtDate(s) {
  if (!s) return '';
  const p = s.split('-');
  if (p.length === 1) return 'en ' + p[0];
  if (p.length === 2) return 'en ' + MOIS[+p[1] - 1] + ' ' + p[0];
  return (+p[2] === 1 ? '1er' : +p[2]) + ' ' + MOIS[+p[1] - 1] + (p[0] === String(new Date().getFullYear()) ? '' : ' ' + p[0]);
}
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const tsort = t => String(t || '').replace(/\d+/g, d => d.padStart(4, '0'));
// Numéro de tome : 1 à 3 chiffres seulement (« 1789 » ou une date n'est pas un numéro de tome)
const tomeNum = t => { const m = String(t || '').trim().match(/^(\d{1,3})(?!\d)/); return m ? +m[0] : null; };
// Google Sheets transforme parfois « 2.1 » en date (2 janvier) : on remet le tome tel qu'il a été tapé
const fixTome = b => { const m = String(b.tome || '').match(/^\d{4}-(\d{2})-(\d{2})$/); if (m) b.tome = +m[2] + '.' + +m[1]; return b; };
// Trous d'une série : on ne signale rien d'absurde (au-delà de 30 tomes manquants, c'est une erreur de saisie)
function missing(nums) {
  if (!nums.length) return [];
  const have = new Set(nums), max = Math.max(...nums), miss = [];
  for (let n = 1; n < max; n++) if (!have.has(n)) miss.push(n);
  return miss.length > 30 ? [] : miss;
}
const okCover = c => !!c && /^(https:\/\/|data:image\/)/.test(c);
const PALETTE = ['#24395C', '#B9562F', '#0E6E73', '#7A4B8C', '#2F5D8C', '#8C6A4A', '#B32025', '#3B5E46', '#5B2C4A', '#C79A3A'];
const hashColor = s => PALETTE[[...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % PALETTE.length];
const TYPES = ['BD', 'Manga', 'Comics', 'Livre'];
const EDITIONS = ['', 'Collector', 'Signé', 'Tirage de tête', 'Édition spéciale'];

/* ================= État ================= */
const S = {
  cfg: store.get('cfg', null),
  books: store.get('books', []).map(fixTome),
  ignored: store.get('ignored', []),
  queue: store.get('queue', []),
  tab: store.get('tab', 'lib'),
  lieu: store.get('lieu', 'Tous'),
  sort: store.get('sort', 'titre'),
  q: '', searching: false,
  ym: today().slice(0, 7),
  year: String(new Date().getFullYear()),
  online: true, loaded: false,
  // v4.3
  series: store.get('series', {}),            // statut des séries : { clé: { s: 'encours'|'finie', n: tomes parus } }
  srv: store.get('srv', ''),                  // version du script Google (vide = pas encore connue)
  lieuDefault: store.get('lieuDef', 'Strasbourg'),
  valise: store.get('valise', { dest: 'Levallois', ids: [] }),
  vq: '', offline: store.get('offline', null),
  // v4.4
  view: store.get('view', 'covers'),         // étagère : 'covers' (couvertures) ou 'spines' (tranches)
  vitK: 'all',                                // filtre de la vitrine
  // v4.5
  ftype: store.get('ftype', ''),              // filtre par type (BD, Manga…) ou ''
  ftags: store.get('ftags', []),              // étiquettes cochées (toutes doivent correspondre)
  tagX: store.get('tagX', []),                // étiquettes créées mais encore vides
  tagSeen: store.get('tagSeen', []),          // suggestions déjà vues
  // v4.6
  pend: store.get('pend', null) || Object.fromEntries(Object.entries(store.get('tagsLocal', {})).map(([id, v]) => [id, { etiquettes: v }])),
                                              // champs en attente d'un script à jour : { id: { champ: valeur } }
  prefs: store.get('prefs', {}),              // réglages gardés dans le script : objectif, étiquettes vides…
  prefsDirty: store.get('prefsDirty', false),
  guest: false,                               // lien visiteur : lecture seule
  // v4.7 : disques
  albums: store.get('albums', []),            // les lignes de type « Album », à part des livres
  coll: store.get('coll', 'livres'),          // collection affichée : 'livres' ou 'disques'
  aview: store.get('aview', 'bac'),           // disques : 'bac' ou 'mur'
  agenre: ''                                  // filtre de genre ('' = tous, '__wish' = à écouter)
};
const tints = store.get('tints', {});
const byId = id => S.books.find(b => b.id === id) || S.albums.find(b => b.id === id);
const owned = () => S.books.filter(b => b.statut !== 'wishlist');
const wishes = () => S.books.filter(b => b.statut === 'wishlist');
const lieux = () => { const s = new Set(['Strasbourg', 'Levallois']); owned().forEach(b => b.lieu && s.add(b.lieu)); return [...s]; };

/* ================= Lectures ================= */
function reads(b) {
  try { const a = JSON.parse(b.lectures || '[]'); if (Array.isArray(a) && a.length) return a; } catch (e) {}
  if (b.lecture === 'lu') return [{ d: '', f: '', e: 'lu' }];
  if (b.lecture === 'encours') return [{ d: '', f: '', e: 'encours' }];
  return [];
}
const current = b => reads(b).find(r => r.e === 'encours');
const isRead = b => reads(b).some(r => r.e === 'lu');
const lastFinish = b => reads(b).filter(r => r.e === 'lu').map(r => r.f || '').sort().pop() || '';
function readsPatch(arr) {
  return { lectures: JSON.stringify(arr), lecture: arr.some(r => r.e === 'encours') ? 'encours' : arr.some(r => r.e === 'lu') ? 'lu' : '' };
}

/* ================= Réseau ================= */
async function call(a, args) {
  if (!S.cfg) throw new Error('Pas connecté');
  const r = await fetch(S.cfg.url, { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ k: S.cfg.key, a, args: args || [] }) });
  const j = await r.json();
  if (!j.ok) { const e = new Error(j.error || 'Erreur'); e.server = true; throw e; }
  return j.result;
}
function save() { store.set('books', S.books); store.set('albums', S.albums); store.set('queue', S.queue); }
function enqueue(a, args) { if (S.guest) return; S.queue.push({ a, args }); save(); flush(); }
let flushing = false, retry = null;
async function flush() {
  if (flushing || !S.queue.length) { syncBadge(); return; }
  flushing = true; clearTimeout(retry);
  try {
    while (S.queue.length) {
      const op = S.queue[0];
      try { await call(op.a, op.args); if (op.a === 'prefs') { S.prefsDirty = false; store.set('prefsDirty', false); } }
      catch (e) {
        if (e.server && /introuvable/i.test(e.message)) { /* livre déjà supprimé ailleurs : on oublie */ }
        else if (e.server && /Clé/.test(e.message)) { badKey(); break; }
        else if (e.server && /Action inconnue/.test(e.message) && op.a === 'prefs') { /* script d'avant la v4.6 : réglages gardés sur le téléphone */ }
        else if (e.server && /Action inconnue/.test(e.message)) { S.srv = 'old'; store.set('srv', 'old'); /* script pas encore mis à jour : gardé sur le téléphone */ }
        else if (e.server && /Lecture seule/.test(e.message)) { /* lien visiteur : rien n'est envoyé */ }
        else throw e;
      }
      S.queue.shift(); save();
    }
    S.online = true;
  } catch (e) {
    S.online = false; retry = setTimeout(flush, 20000);
  }
  flushing = false; syncBadge();
}
async function refresh() {
  if (!S.cfg) return;
  await flush();
  if (S.queue.length) return;
  try {
    const d = await call('data');
    const all = (d.books || []).map(fixTome); S.albums = all.filter(b => b.type === 'Album'); S.books = all.filter(b => b.type !== 'Album'); S.ignored = d.ignored || []; S.online = true; S.loaded = true;
    mergePending(d.v);
    if (d.role === 'guest') S.guest = true;
    S.guestOn = !!d.guest;
    if (d.prefs) { if (S.prefsDirty && parseFloat(d.v) >= 4.6) S.queue.push({ a: 'prefs', args: [S.prefs] }); else if (!S.prefsDirty) S.prefs = d.prefs; store.set('prefs', S.prefs); if (Array.isArray(S.prefs.tagX)) { S.tagX = S.prefs.tagX; store.set('tagX', S.tagX); } }
    if (d.series) {
      // Séries réglées pendant que le script était ancien : on les envoie maintenant.
      if (S.srv === 'old') Object.keys(S.series).forEach(k => { if (!d.series[k]) { d.series[k] = S.series[k]; S.queue.push({ a: 'series', args: [k, S.series[k]] }); } });
      S.series = d.series;
    }
    S.srv = d.v || 'old';
    store.set('books', S.books); store.set('albums', S.albums); store.set('ignored', S.ignored); store.set('series', S.series); store.set('srv', S.srv);
    render(); warmCovers(); if (S.queue.length) { save(); flush(); }
  } catch (e) {
    S.online = false; S.loaded = true;
    if (e.server && /Clé/.test(e.message)) badKey(); else { render(); toast('Hors ligne : tu vois la dernière version enregistrée.'); }
  }
}
function syncBadge() {
  const el = $('#sync'); if (!el) return;
  el.innerHTML = S.queue.length ? '<i></i>' + S.queue.length + (S.queue.length > 1 ? ' modifications' : ' modification') + ' en attente' : (S.online ? '' : '<i></i>Hors ligne');
}
window.addEventListener('online', flush);

/* Modifier un livre : l'écran change tout de suite, l'envoi suit. */
function patch(id, f, undoLabel) {
  const b = byId(id); if (!b) return;
  const before = {}; Object.keys(f).forEach(k => before[k] = b[k] == null ? '' : b[k]);
  Object.assign(b, f);
  const send = notePending(id, f);
  if (Object.keys(send).length) enqueue('update', [id, send]);
  render(); refreshFiche();
  if (undoLabel) toast(undoLabel, () => patch(id, before));
}
const FIELDS = ['titre', 'tome', 'auteur', 'type', 'lieu', 'statut', 'couverture', 'isbn', 'verifie', 'emplacement', 'edition', 'achat', 'etiquettes'];
function mkRow(b) {
  const row = { id: uid(), titre: '', tome: '', auteur: '', type: 'BD', lieu: '', statut: 'possede', couverture: '', ajoute_le: today(),
    note: '', isbn: '', verifie: 'oui', lecture: '', etoiles: '', lectures: '', phrase: '', achat: '', emplacement: '', edition: '', etiquettes: '' };
  FIELDS.forEach(k => { if (b[k] != null) row[k] = b[k]; });
  return row;
}
function addLocal(b) {
  const row = mkRow(b);
  S.books.push(row); enqueue('add', [row]); render();
  return row;
}
/* Plusieurs livres d'un coup (inventaire) : un seul envoi au Sheet. */
function addMany(list, extraOps) {
  const rows = list.map(mkRow);
  S.books.push(...rows);
  enqueue('batch', [rows.map(r => ({ a: 'add', args: [r] })).concat(extraOps || [])]); render();
  return rows;
}
function removeLocal(id) {
  const b = byId(id); if (!b) return;
  const al = b.type === 'Album';
  if (al) S.albums = S.albums.filter(x => x !== b); else S.books = S.books.filter(x => x !== b);
  enqueue('remove', [id]);
  closeFiche(); render();
  toast('« ' + b.titre + ' » supprimé', () => { (al ? S.albums : S.books).push(b); enqueue('restore', [b]); render(); });
}

/* ================= Couvertures ================= */
function coverHTML(b, extra) {
  const inner = okCover(b.couverture)
    ? `<img src="${esc(b.couverture)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
    : `<div class="face" style="background:${hashColor(b.titre)}"><span>${esc(b.titre)}</span>${b.tome ? `<small>${/^\d/.test(b.tome) ? 'Tome ' : ''}${esc(b.tome)}</small>` : '<small>' + esc((b.auteur || '').split(',')[0]) + '</small>'}</div>`;
  return `<div class="cov${b.edition ? ' ed' : ''}">${inner}${b.edition ? `<span class="edm" title="${esc(b.edition)}"></span>` : ''}${extra || ''}</div>`;
}
function bookHTML(b, opts) {
  opts = opts || {};
  const extra = (opts.badge ? `<span class="badge${opts.badge.done ? ' done' : ''}">${esc(opts.badge.t)}</span>` : opts.count > 1 ? `<span class="badge">${opts.count}</span>` : '') +
    (opts.tag ? `<span class="tag">${esc(opts.tag)}</span>` : '') + (opts.inbag ? '<span class="inbag"></span>' : '') + (current(b) && !opts.noRibbon ? '<span class="ribbon" title="En cours"></span>' : '');
  return `<button class="book${opts.count > 1 ? ' stack' : ''}" data-act="${opts.act || 'open'}" data-id="${esc(b.id)}"${opts.key ? ` data-key="${esc(opts.key)}"` : ''} aria-label="${esc(b.titre + (b.tome ? ', tome ' + b.tome : ''))}">${coverHTML(b, extra)}<div class="ttl">${esc(b.titre)}${b.tome && !(opts.count > 1) ? ' · ' + esc(b.tome) : ''}</div><div class="au">${esc(b.auteur)}</div></button>`;
}
/* Teinte dominante d'une couverture, pour colorer la fiche. */
function tintOf(b) {
  const k = b.couverture && b.couverture.slice(0, 120) + b.couverture.length;
  if (k && tints[k]) return Promise.resolve(tints[k]);
  const fallback = shade(hashColor(b.titre));
  if (!okCover(b.couverture)) return Promise.resolve(fallback);
  return new Promise(res => {
    const img = new Image(); img.crossOrigin = 'anonymous';
    const done = c => { if (c) { tints[k] = c; store.set('tints', tints); } res(c || fallback); };
    img.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = 24; c.height = 36;
        const x = c.getContext('2d'); x.drawImage(img, 0, 0, 24, 36);
        const d = x.getImageData(0, 0, 24, 36).data; let r = 0, g = 0, bl = 0, w = 0;
        for (let i = 0; i < d.length; i += 4) {
          const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
          const wt = 0.15 + (mx - mn) / 255; r += d[i] * wt; g += d[i + 1] * wt; bl += d[i + 2] * wt; w += wt;
        }
        done(shade('#' + [r, g, bl].map(v => pad(Math.round(v / w).toString(16))).join('')));
      } catch (e) { done(null); }
    };
    img.onerror = () => done(null);
    img.src = b.couverture;
  });
}
/* Assombrit une couleur jusqu'à ce que le texte blanc soit bien lisible. */
function shade(hex) {
  let [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const lum = () => [r, g, b].map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [.2126, .7152, .0722][i], 0);
  for (let i = 0; i < 30 && lum() > 0.11; i++) { r *= .92; g *= .92; b *= .92; }
  return '#' + [r, g, b].map(v => pad(Math.round(v).toString(16))).join('');
}

/* ================= Séries ================= */
const skey = b => norm(b.titre) + '|' + (b.type || '');
function groupsOf(list) {
  const m = new Map();
  list.forEach(b => { const k = b.tome ? skey(b) : 'x|' + b.id; if (!m.has(k)) m.set(k, []); m.get(k).push(b); });
  return [...m.entries()].map(([k, arr]) => { arr.sort((a, b) => tsort(a.tome).localeCompare(tsort(b.tome))); return { key: k, books: arr, first: arr[0] }; });
}
/* Ce que tu as dit d'une série : en cours ou terminée, et combien de tomes sont parus. */
const sInfo = k => S.series[k] || {};
const ownNums = g => g.books.filter(b => b.statut !== 'wishlist').map(b => tomeNum(b.tome)).filter(n => n != null);
function seriesMiss(g) {
  const nums = ownNums(g), inf = sInfo(g.key);
  if (inf.n) { const have = new Set(nums), m = []; for (let n = 1; n <= inf.n; n++) if (!have.has(n)) m.push(n); return m.length > 30 ? [] : m; }
  return missing(nums);
}
function badgeOf(g) {
  const inf = sInfo(g.key), own = g.books.filter(b => b.statut !== 'wishlist').length;
  if (inf.n) return { t: own + '/' + inf.n, done: own >= inf.n };
  return g.books.length > 1 ? { t: String(g.books.length) } : null;
}
function setSeries(key, inf) {
  if (!inf.s && !inf.n) delete S.series[key]; else S.series[key] = inf;
  store.set('series', S.series); enqueue('series', [key, inf]); render();
}
/* « 1, 2, 3, 4, 6 » devient « 1 à 4, 6 ». */
function ranges(nums) {
  const a = [...new Set(nums)].sort((x, y) => x - y), out = [];
  for (let i = 0; i < a.length; i++) { let j = i; while (j + 1 < a.length && a[j + 1] === a[j] + 1) j++; out.push(j > i + 1 ? a[i] + ' à ' + a[j] : j === i + 1 ? a[i] + ', ' + a[j] : String(a[i])); i = j; }
  return out.join(', ');
}
function holes() {
  return groupsOf(owned()).filter(g => g.books.length > 0).map(g => {
    const miss = seriesMiss(g);
    return miss.length ? { g, miss } : null;
  }).filter(Boolean);
}
function nextTomes() {
  const all = S.books, out = [];
  groupsOf(all).forEach(g => {
    const nums = g.books.map(b => tomeNum(b.tome)).filter(n => n != null);
    if (!nums.length || !g.books.some(b => b.statut !== 'wishlist')) return;
    const n = Math.max(...nums) + 1, key = skey(g.first) + '#' + n, inf = sInfo(g.key);
    if (inf.s === 'finie' && !inf.n) return;   // série terminée : il n'y a pas de tome suivant
    if (inf.n && n > inf.n) return;             // ce tome n'est pas encore paru
    if (!S.ignored.includes(key)) out.push({ g, n, key });
  });
  return out;
}

/* ================= Rendu principal ================= */
const app = $('#app');
function render() {
  if (!S.cfg) return renderWelcome();
  $('#tabs').hidden = false;
  document.querySelectorAll('#tabs [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === S.tab));
  if (!S.loaded && !S.books.length) { app.innerHTML = '<div class="top"><h1>Bibliothèque</h1></div><p class="sub">Ouverture de tes étagères…</p><div class="skel"></div><div class="skel"></div>'; return; }
  (({ lib: renderLib, journal: renderJournal, envies: renderEnvies, bilan: renderBilan, covers: renderCovers, valise: renderValise, settings: renderSettings })[S.tab] || renderLib)();
  syncBadge();
}
const header = (title, right) => `<div class="top"><h1>${title}</h1>${right || ''}</div>`;

/* ---------- Bibliothèque ---------- */
const IC = {
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
  scan: '<svg viewBox="0 0 24 24"><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M8 8v8M11 8v8M14 8v8M17 8v8"/></svg>',
  bag: '<svg viewBox="0 0 24 24"><rect x="4" y="7.5" width="16" height="12" rx="2"/><path d="M9 7.5V5.5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 5.5v2M4 12.5h16"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  chev: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>',
  covers: '<svg viewBox="0 0 24 24"><rect x="3.5" y="4" width="7" height="10" rx="1"/><rect x="13.5" y="4" width="7" height="10" rx="1"/><path d="M3 19h18"/></svg>',
  spines: '<svg viewBox="0 0 24 24"><path d="M4.5 19V6M8 19V4M11.5 19V8M15 19V5"/><path d="M17.6 7.2 20.8 18.6"/><path d="M3 21h18"/></svg>',
  camera: '<svg viewBox="0 0 24 24"><path d="M4 8h3l1.6-2.4h6.8L17 8h3v11H4z"/><circle cx="12" cy="13.2" r="3.4"/></svg>'
};
/* Ce que montre l'étagère : tout ce qui correspond à la recherche (envies comprises), sinon le lieu choisi. */
function libList() {
  const q = norm(S.q);
  if (q) return S.books.filter(b => norm([b.titre, b.auteur, b.tome, b.type, b.lieu, b.emplacement, b.edition, b.etiquettes, b.isbn, b.statut === 'wishlist' ? 'envie' : '', dedSearch(b)].join(' ')).includes(q));
  return owned().filter(b => (S.lieu === 'Tous' || b.lieu === S.lieu) && passFilters(b));
}
const dedSearch = b => { const d = dedOf(b); return d ? 'dedicace dedicacee ' + (d.par || '') + ' ' + (d.ou || '') + ' ' + monthText(d.q) : ''; };
const scriptOld = () => S.srv === 'old' && S.online;
function renderLib() {
  if (S.coll === 'disques') return renderDisques();
  const mine = owned();
  const reading = mine.filter(current).sort((a, b) => (current(b).d || '').localeCompare(current(a).d || ''));
  const counts = {}; mine.forEach(b => counts[b.lieu || '?'] = (counts[b.lieu || '?'] || 0) + 1);
  const q = norm(S.q), list = libList();
  const lev = counts.Levallois || 0, bag = S.valise.ids.filter(byId).length, vit = S.lieu === 'Vitrine';
  app.innerHTML = collSwitch() + header('Bibliothèque', `<div class="hbtns"><button class="round" data-act="scanmenu" aria-label="Scanner des livres">${IC.scan}</button><button class="round${bag ? ' dot' : ''}" data-act="valise" aria-label="Valise${bag ? ', ' + bag + ' livres' : ''}">${IC.bag}${bag ? `<em>${bag}</em>` : ''}</button><button class="round" data-act="search" aria-label="Rechercher">${IC.search}</button></div>`) +
    `<p class="sub">${mine.length} livre${mine.length > 1 ? 's' : ''}${lev ? `, dont ${lev} à Levallois` : ''} <span id="sync" class="sync"></span></p>` +
    (S.guest ? `<p class="visit">Tu visites cette bibliothèque : touche un livre pour le voir de plus près.</p>` : '') +
    (S.searching ? `<div class="tools"><label class="search"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input id="q" type="search" placeholder="Titre, auteur, série, étagère…" value="${esc(S.q)}" autocomplete="off" aria-label="Rechercher"></label><button class="btn alt" data-act="search">OK</button></div>` : '') +
    `<div id="libx"${q ? ' hidden' : ''}>` +
    (scriptOld() ? `<button class="nudge" data-act="settings"><span style="flex:1"><b>Mets à jour le script Google</b><span>Sans ça, l'emplacement, l'édition et les séries restent seulement sur ce téléphone.</span></span>${IC.chev}</button>` : '') +
    (!scriptOld() && scriptBehind() ? `<button class="nudge" data-act="settings"><span style="flex:1"><b>Mets à jour le script Google, une dernière fois</b><span>Ensuite, plus jamais de copier-coller. En attendant, tes changements restent sur ce téléphone.</span></span>${IC.chev}</button>` : '') +
    (!S.searching ? nudgeHTML() : '') +
    (reading.length ? `<div class="now">${reading.map(b => {
      const r = current(b), n = r.d ? daysBetween(r.d, today()) : null;
      return `<div class="nowi">${bookHTML(b, { noRibbon: true })}<div style="flex:1;min-width:0;padding-bottom:4px"><span class="since">${n == null ? 'En cours' : n === 0 ? 'Commencé aujourd\'hui' : 'En cours depuis ' + n + ' jour' + (n > 1 ? 's' : '')}</span><b>${esc(b.titre)}${b.tome ? ', tome ' + esc(b.tome) : ''}</b><span class="au">${esc(b.auteur)}</span></div></div>`;
    }).join('')}</div>` : '') + pileHTML() +
    `<div class="places" role="tablist">${['Tous', ...lieux()].map(l => `<button data-act="lieu" data-v="${esc(l)}" class="${S.lieu === l ? 'on' : ''}">${esc(l)}<span>${l === 'Tous' ? mine.length : counts[l] || 0}</span></button>`).join('')}<button data-act="lieu" data-v="Vitrine" class="vtab${vit ? ' on' : ''}">Vitrine<span>${vitrine().length}</span></button></div>${vit ? '' : chipsHTML()}
      <div class="tools"${vit ? ' hidden' : ''}><select id="sort" aria-label="Trier"><option value="titre">Tri par titre</option><option value="auteur">Tri par auteur</option>${mine.some(b => b.emplacement) ? '<option value="emplacement">Par emplacement</option>' : ''}${new Set(S.books.map(b => b.ajoute_le)).size > 1 ? '<option value="ajout">Derniers ajoutés</option>' : ''}<option value="lu">Derniers lus</option></select>
        <div class="vsw" role="group" aria-label="Affichage de l'étagère"><button data-act="view" data-v="covers" class="${S.view !== 'spines' ? 'on' : ''}" aria-label="Couvertures" aria-pressed="${S.view !== 'spines'}">${IC.covers}</button><button data-act="view" data-v="spines" class="${S.view === 'spines' ? 'on' : ''}" aria-label="Tranches" aria-pressed="${S.view === 'spines'}">${IC.spines}</button></div></div></div>` +
    (!vit && filtersOn() ? `<p class="hint fcount" style="margin-top:12px"${q ? ' hidden' : ''}>${list.length} livre${list.length > 1 ? 's' : ''} · ${esc([S.ftype].concat(S.ftags).filter(Boolean).join(' + '))}${S.lieu !== 'Tous' ? ' · ' + esc(S.lieu) : ''}</p>` : '') +
    `<p class="hint" id="qcount" style="margin-top:14px"${q ? '' : ' hidden'}>${countText(list)}</p>` +
    `<div id="shelf"></div>`;
  const sel = $('#sort'); if (sel) sel.value = sel.querySelector(`option[value="${S.sort}"]`) ? S.sort : 'titre';
  drawShelf(list, !!q);
  if (S.searching) { const i = $('#q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
}
const countText = list => list.length + ' résultat' + (list.length > 1 ? 's' : '');
/* Pendant la frappe, on ne redessine que les résultats : le clavier reste ouvert. */
function updateSearch() {
  const x = $('#libx'), c = $('#qcount'); if (!x || !c) return render();
  const q = norm(S.q), list = libList();
  x.hidden = !!q; c.hidden = !q; c.textContent = countText(list);
  drawShelf(list, !!q);
}
function sorted(gs) {
  const by = { titre: g => norm(g.first.titre), auteur: g => norm(g.first.auteur) + norm(g.first.titre) };
  if (S.sort === 'ajout') return gs.sort((a, b) => Math.max(...b.books.map(x => +new Date(x.ajoute_le || 0))) - Math.max(...a.books.map(x => +new Date(x.ajoute_le || 0))));
  if (S.sort === 'lu') return gs.sort((a, b) => (b.books.map(lastFinish).sort().pop() || '').localeCompare(a.books.map(lastFinish).sort().pop() || '') || by.titre(a).localeCompare(by.titre(b)));
  const f = by[S.sort] || by.titre; return gs.sort((a, b) => f(a).localeCompare(f(b), 'fr'));
}
function drawShelf(list, flat) {
  const el = $('#shelf'); if (!el) return;
  if (!flat && S.lieu === 'Vitrine') return drawVitrine(el);
  if (!list.length) { el.innerHTML = `<div class="empty"><b>${S.q ? 'Rien trouvé' : 'Étagère vide'}</b>${S.q ? 'Essaie un autre mot, ou ajoute ce livre avec le bouton +.' : 'Ajoute un livre avec le bouton +.'}</div>`; return; }
  if (flat) { el.innerHTML = `<div class="grid">${list.map(b => bookHTML(b, { tag: b.statut === 'wishlist' ? 'Envie' : b.lieu && S.lieu !== 'Tous' && b.lieu !== S.lieu ? b.lieu : '' })).join('')}</div>`; return; }
  if (S.view === 'spines') return drawSpines(el, list);
  const w = Math.min(window.innerWidth, 1100) - 56, min = window.innerWidth >= 700 ? 112 : 66, gap = 14;
  const cols = Math.max(3, Math.floor((w + gap) / (min + gap)));
  let html = '<div class="shelf">';
  sections(list).forEach(sec => {
    const gs = sorted(groupsOf(sec.books));
    if (sec.label != null) html += `<div class="shlab"><b>${esc(sec.label)}</b><span>${sec.books.length}</span></div>`;
    for (let i = 0; i < gs.length; i += cols) {
      html += `<div class="row" style="grid-template-columns:repeat(${cols},minmax(0,1fr))">` +
        gs.slice(i, i + cols).map(g => bookHTML(g.books.find(current) || g.first, { count: g.books.length, badge: badgeOf(g), act: g.books.length > 1 ? 'series' : 'open', key: g.key })).join('') +
        '</div><div class="plank"></div>';
    }
  });
  el.innerHTML = html + '</div>';
}
/* Tri « Par emplacement » : une étagère par emplacement (« salon, étagère 3 »), les livres sans emplacement à la fin. */
function sections(list) {
  if (S.sort !== 'emplacement') return [{ label: null, books: list }];
  const m = new Map(), none = 'Sans emplacement';
  list.forEach(b => {
    const l = (S.lieu === 'Tous' && b.lieu ? b.lieu + (b.emplacement ? ' · ' + b.emplacement : '') : b.emplacement) || (S.lieu === 'Tous' && b.lieu ? b.lieu : none);
    if (!m.has(l)) m.set(l, []); m.get(l).push(b);
  });
  return [...m.entries()].sort((a, b) => (a[0] === none) - (b[0] === none) || a[0].localeCompare(b[0], 'fr', { numeric: true })).map(([label, books]) => ({ label, books }));
}
let rz; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => S.tab === 'lib' && render(), 150); });

/* ---------- Journal ---------- */
function dayMap() {
  const m = {}, t = today();
  S.books.forEach(b => reads(b).forEach(r => {
    if (!r.d || r.d.length < 10) return;
    const end = r.f && r.f.length === 10 ? r.f : r.e === 'encours' ? t : r.d;
    for (let d = r.d, i = 0; d <= end && i < 400; d = addDays(d, 1), i++) {
      (m[d] = m[d] || []).push({ b, start: r.d, end: d === r.f && r.e === 'lu' });
    }
  }));
  Object.values(m).forEach(a => a.sort((x, y) => y.start.localeCompare(x.start)));
  return m;
}
function finishedIn(prefix) {
  const out = [];
  S.books.forEach(b => reads(b).forEach(r => { if (r.e === 'lu' && r.f && r.f.startsWith(prefix)) out.push({ b, f: r.f }); }));
  return out.sort((a, b) => b.f.localeCompare(a.f));
}
function renderJournal() {
  const [y, mo] = S.ym.split('-').map(Number);
  const first = new Date(y, mo - 1, 1), lead = (first.getDay() + 6) % 7, nd = new Date(y, mo, 0).getDate();
  const m = dayMap(), t = today();
  let cells = '';
  for (let i = 0; i < lead; i++) cells += '<div class="day out"></div>';
  for (let d = 1; d <= nd; d++) {
    const key = S.ym + '-' + pad(d), e = (m[key] || [])[0], fut = key > t;
    const inner = e ? (okCover(e.b.couverture) ? `<img src="${esc(e.b.couverture)}" alt="" loading="lazy">` : `<div class="face" style="background:${hashColor(e.b.titre)}">${esc(e.b.titre)}</div>`) : '';
    const ends = (m[key] || []).some(x => x.end);
    cells += e ? `<button class="day has${key === t ? ' today' : ''}${ends ? ' end' : ''}" data-act="open" data-id="${esc(e.b.id)}" aria-label="${d} : ${esc(e.b.titre)}"><span class="n">${d}</span>${inner}</button>`
      : `<div class="day${key === t ? ' today' : ''}${fut ? ' out' : ''}"><span class="n">${d}</span></div>`;
  }
  const fin = finishedIn(S.ym), fy = finishedIn(String(y));
  const daysRead = Object.keys(m).filter(k => k.startsWith(S.ym)).length;
  const approx = S.books.reduce((n, b) => n + reads(b).filter(r => r.e === 'lu' && r.f && r.f.length < 10 && r.f.startsWith(S.ym)).length, 0);
  app.innerHTML = header('Journal', '<span id="sync" class="sync"></span>') +
    `<div class="month"><b>${MOIS[mo - 1]} ${y}</b><div><button class="round" data-act="month" data-v="-1" aria-label="Mois précédent"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button><button class="round" data-act="month" data-v="1" aria-label="Mois suivant"${S.ym >= t.slice(0, 7) ? ' disabled style="opacity:.35"' : ''}><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button></div></div>` +
    `<div class="cal">${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(d => `<div class="dow">${d}</div>`).join('')}${cells}</div>` +
    `<div class="stat3"><div><b>${fin.length}</b><span>fini${fin.length > 1 ? 's' : ''} ce mois</span></div><div><b>${daysRead}</b><span>jour${daysRead > 1 ? 's' : ''} de lecture</span></div><div><b>${fy.length}${goalOf(String(y)) ? `<em class="of"> / ${goalOf(String(y))}</em>` : ''}</b><span>fini${fy.length > 1 ? 's' : ''} en ${y}</span></div></div>` +
    (fin.length ? `<h2>Finis en ${MOIS[mo - 1]}</h2><div class="grid">${fin.map(x => bookHTML(x.b)).join('')}</div>` : '') +
    (approx ? `<p class="hint" style="margin-top:12px">Plus ${approx} lecture${approx > 1 ? 's' : ''} datée${approx > 1 ? 's' : ''} au mois seulement.</p>` : '') +
    `<h2>Lectures passées</h2><p class="hint">Ajoute ce que tu as lu avant l'appli, même avec une date approximative. Les stats en tiendront compte.</p><div class="btns" style="padding:0 20px"><button class="btn alt" data-act="past">Ajouter des lectures passées</button></div>`;
}

/* ---------- Envies ---------- */
function renderEnvies() {
  const w = wishes().sort((a, b) => (b.ajoute_le || '').localeCompare(a.ajoute_le || ''));
  const sug = nextTomes().slice(0, 12);
  app.innerHTML = header('Envies', '<span id="sync" class="sync"></span><button class="btn alt shopbtn" data-act="sshop">' + IC.scan + 'En librairie</button>') + `<p class="sub">${w.length} livre${w.length > 1 ? 's' : ''} sur ta liste</p>` +
    (w.length ? `<div class="grid">${w.map(b => bookHTML(b)).join('')}</div>` : `<div class="empty"><b>Aucune envie pour l'instant</b>Touche + puis « Je le veux » pour noter un livre à acheter.</div>`) +
    (sug.length ? `<h2>Tomes suivants de tes séries</h2><div class="list" style="padding:0 20px">${sug.map(s => `<div class="li">${coverHTML(s.g.first)}<div><b>${esc(s.g.first.titre)}, tome ${s.n}</b><small>Tu as jusqu'au tome ${s.n - 1}</small></div><button class="btn alt" style="min-height:40px;padding:0 12px" data-act="wishnext" data-key="${esc(s.key)}">Ajouter</button><button class="round" data-act="ignore" data-key="${esc(s.key)}" aria-label="Ignorer"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`).join('')}</div><p class="hint" style="margin-top:8px">Série terminée ou tome pas encore paru ? Indique le nombre de tomes parus dans la page de la série, ou touche la croix.</p>` : '');
}

/* ---------- Bilan ---------- */
function renderBilan() {
  const mine = owned(), y = S.year;
  const fy = finishedIn(y), years = new Set([String(new Date().getFullYear())]);
  S.books.forEach(b => reads(b).forEach(r => r.f && years.add(r.f.slice(0, 4))));
  const byMonth = Array(12).fill(0); fy.forEach(x => { if (x.f.length >= 7) byMonth[+x.f.slice(5, 7) - 1]++; });
  const mx = Math.max(1, ...byMonth), curM = y === String(new Date().getFullYear()) ? new Date().getMonth() : 11;
  const read = mine.filter(isRead).length, enc = mine.filter(current).length;
  const lieuC = {}; mine.forEach(b => lieuC[b.lieu || 'Sans lieu'] = (lieuC[b.lieu || 'Sans lieu'] || 0) + 1);
  const lcol = { Strasbourg: 'var(--acc)', Levallois: 'var(--warm)' };
  const auth = {}; mine.forEach(b => String(b.auteur || '').split(/,|&| et /).map(s => s.trim()).filter(s => s && s !== '?' && !/collectif/i.test(s)).forEach(a => auth[a] = (auth[a] || 0) + 1));
  const top = Object.entries(auth).sort((a, b) => b[1] - a[1]).slice(0, 6), tmx = top.length ? top[0][1] : 1;
  const hs = holes();
  const yearBooks = fy.slice().reverse();
  const dorm = owned().filter(b => b.lieu === 'Levallois' && !isRead(b) && !current(b));
  app.innerHTML = header('Bilan', `<div class="hbtns"><select id="year" aria-label="Année" style="width:auto;min-height:44px">${[...years].sort().reverse().map(v => `<option${v === y ? ' selected' : ''}>${v}</option>`).join('')}</select><button class="round" data-act="settings" aria-label="Réglages">${IC.gear}</button></div>`) +
    `<div class="stat3"><div><b>${fy.length}</b><span>livre${fy.length > 1 ? 's' : ''} fini${fy.length > 1 ? 's' : ''} en ${y}</span></div><div><b>${mine.length ? Math.round(read / mine.length * 100) : 0} %</b><span>de ta collection lue</span></div><div><b>${enc}</b><span>en cours</span></div></div>` + goalHTML(y) +
    (y === String(new Date().getFullYear()) && new Date().getMonth() === 11 && goalOf(y) ? goalHTML(String(+y + 1)) : '') +
    `<h2>L'étagère de ${y}</h2>` + (yearBooks.length ? `<div class="yearshelf">${yearBooks.map(x => `<button class="spine" data-act="open" data-id="${esc(x.b.id)}" style="height:${150 + (x.b.titre.length % 5) * 14}px;background:${tints[(x.b.couverture || '').slice(0, 120) + (x.b.couverture || '').length] || hashColor(x.b.titre)};border:0" aria-label="${esc(x.b.titre)}"><span>${esc(x.b.titre)}</span></button>`).join('')}</div><div class="plank" style="margin:0 20px"></div>` : `<p class="hint">Les livres que tu finis en ${y} viendront se ranger ici, dans l'ordre de lecture.</p>`) +
    `<h2>Mois par mois</h2><div class="bars">${byMonth.map((n, i) => `<div class="bar${i === curM ? ' cur' : ''}"><span>${MOISC[i]}</span><i style="width:${n / mx * 100}%;${n ? '' : 'opacity:.2'}"></i><em>${n || ''}</em></div>`).join('')}</div>` +
    `<h2>Où sont tes livres</h2><div class="split">${Object.entries(lieuC).map(([l, n]) => `<i style="width:${n / mine.length * 100}%;background:${lcol[l] || 'var(--faint)'}"></i>`).join('')}</div><div class="legend">${Object.entries(lieuC).map(([l, n]) => `<span><b>${n}</b> ${esc(l)}</span>`).join('')}</div>` +
    (dorm.length ? `<button class="nudge" data-act="valise"><span class="stackmini">${dorm.slice(0, 3).map(b => coverHTML(b)).join('')}</span><span style="flex:1;margin-left:12px"><b>${dorm.length} livre${dorm.length > 1 ? 's dorment' : ' dort'} à Levallois</b><span>Pas encore lu${dorm.length > 1 ? 's' : ''}. De quoi remplir la valise.</span></span>${IC.chev}</button>` : '') +
    (top.length ? `<h2>Tes auteurs</h2><div class="bars">${top.map(([a, n]) => `<div class="bar" style="grid-template-columns:minmax(0,9em) minmax(0,1fr) 2em"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(a)}</span><i style="width:${n / tmx * 100}%;background:var(--ink)"></i><em>${n}</em></div>`).join('')}</div>` : '') +
    recordsHTML() + achatsHTML(y) +
    (hs.length ? `<h2>Séries à compléter</h2><div class="holes list">${hs.map(h => `<button class="li" data-act="series" data-key="${esc(h.g.key)}">${coverHTML(h.g.first)}<div><b>${esc(h.g.first.titre)}</b><small>Il manque le${h.miss.length > 1 ? 's tomes' : ' tome'} ${h.miss.join(', ')}</small></div></button>`).join('')}</div>` : '');
}

/* ---------- Accueil (connexion) ---------- */
function renderWelcome() {
  $('#tabs').hidden = true;
  app.innerHTML = `<div class="welcome"><h1>Ma bibliothèque</h1><p>Pour relier l'appli à ton Google Sheet, ouvre le lien de connexion affiché par Apps Script (fonction <b>lienDeConnexion</b>). Tu peux aussi le coller ici.</p>
    <label for="link">Lien de connexion</label><input id="link" type="text" placeholder="https://…#connexion=…" autocomplete="off">
    <div class="btns"><button class="btn" data-act="connect">Se connecter</button>${navigator.clipboard && navigator.clipboard.readText ? '<button class="btn alt" data-act="paste">Coller le lien</button>' : ''}</div><p class="msg" id="wmsg"></p></div>`;
}
function readConnect(s) {
  const m = String(s || '').match(/(connexion|visite)=([A-Za-z0-9_\-=]+)/); if (!m) return null;
  try {
    const raw = atob(m[2].replace(/-/g, '+').replace(/_/g, '/'));
    const i = raw.lastIndexOf('|'); if (i < 0) return null;
    const url = raw.slice(0, i), key = raw.slice(i + 1);
    return /^https:\/\/script\.google(usercontent)?\.com\//.test(url) && key ? (m[1] === 'visite' ? { url, key, guest: true } : { url, key }) : null;
  } catch (e) { return null; }
}
function connect(cfg) {
  S.guest = !!cfg.guest; document.body.classList.toggle('guest', S.guest);
  S.cfg = cfg; store.set('cfg', cfg); S.loaded = false; S.books = []; S.albums = []; render(); refresh();
}
function badKey() {
  toast('Ta clé n\'est plus valable : rouvre le lien de connexion.');
}

/* ================= Fiche d'un livre ================= */
let ficheId = null, ficheBack = false, ficheFrom = null;
function openFiche(id, src) {
  const b = byId(id); if (!b) return;
  const go = () => { ficheId = id; ficheBack = false; drawFiche(); };
  const cov = src && (src.classList.contains('sp') ? src : src.querySelector('.cov'));
  history.pushState({ o: 'fiche' }, '');
  if (document.startViewTransition && cov && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    cov.style.viewTransitionName = 'bk';
    const t = document.startViewTransition(() => { cov.style.viewTransitionName = ''; go(); const c = document.querySelector('.fiche .flip .cov'); if (c) c.style.viewTransitionName = 'bk'; });
    t.finished.finally(() => { const c = document.querySelector('.fiche .flip .cov'); if (c) c.style.viewTransitionName = ''; });
  } else go();
}
function closeFiche(fromPop) {
  const f = $('.fiche'); if (!f) return;
  ficheId = null; document.body.style.overflow = '';
  f.classList.add('out'); setTimeout(() => f.remove(), 180);
  if (!fromPop && history.state && history.state.o === 'fiche') goBack();
  const back = ficheFrom; ficheFrom = null;
  if (back) setTimeout(() => openSeries(back), 200);
}
function refreshFiche() { if (ficheId && $('.fiche')) drawFiche(true); }
function drawFiche(keepScroll) {
  const b = byId(ficheId); if (!b) return closeFiche();
  let f = $('.fiche'), top = f ? f.scrollTop : 0;
  if (!f) { f = document.createElement('div'); f.className = 'fiche'; document.body.appendChild(f); document.body.style.overflow = 'hidden'; }
  if (isAlbum(b)) { drawAlbum(f, b); if (S.guest) guestFiche(f); if (keepScroll) f.scrollTop = top; return ficheTint(f, b); }
  const rs = reads(b), cur = current(b), wish = b.statut === 'wishlist', n = starsOf(b);
  const fin = rs.filter(r => r.e === 'lu');
  const meta = [b.tome ? 'Tome ' + b.tome : '', b.auteur, wish ? 'dans tes envies' : b.lieu ? 'à ' + b.lieu + (b.emplacement ? ', ' + b.emplacement : '') : '', b.edition].filter(Boolean).join(' · ');
  const al = lastName(b.auteur), sk = b.tome ? skey(b) : '', ded = dedOf(b), oldNote = noteObj(b).t;
  const alsoG = al ? groupsOf(owned().filter(x => x.id !== b.id && (!sk || skey(x) !== sk) && lastName(x.auteur) === al)).slice(0, 9) : [];
  const dosDates = rs.length ? rs.map(r => r.e === 'encours' ? 'Commencé ' + (r.d ? 'le ' + fmtDate(r.d) : '') : r.e === 'lu' ? 'Lu ' + (r.f ? (r.f.length === 10 ? 'le ' : '') + fmtDate(r.f) : '') : 'Abandonné').join('<br>') : 'Pas encore lu';
  const primary = wish ? `<button class="btn" data-act="bought">Je l'ai acheté</button>`
    : cur ? `<button class="btn" data-act="finish">J'ai fini</button><button class="btn alt" data-act="drop">Abandonner</button>`
    : `<button class="btn" data-act="start">${fin.length ? 'Relire' : 'Je commence'}</button>${fin.length ? '' : '<button class="btn alt" data-act="readpast">Déjà lu</button>'}<button class="btn alt" data-act="pile">${inPile(b) ? 'Dans ma pile ✓' : 'À lire'}</button>`;
  f.innerHTML = `<div class="in">
    <div class="fbar"><button class="back" data-act="close"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>${ficheFrom ? 'La série' : wish ? 'Envies' : 'Retour'}</button>
    <button class="round" data-act="edit" aria-label="Modifier le titre, l'auteur ou le tome"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg></button></div>
    <button class="flip${ficheBack ? ' back' : ''}" data-act="flip" aria-label="Retourner le livre"><div class="inner">${coverHTML(b)}
      <div class="dos${ded ? ' hasded' : ''}">${ded ? `<div class="dg">${ded.p ? `<img src="${esc(ded.p)}" alt="" referrerpolicy="no-referrer">` : ''}<span>${esc(dedLine(ded))}</span></div>` : ''}<div class="d">${dosDates}${b.achat ? '<br>' + (parseAchat(b.achat).offert ? '' : 'Acheté ') + esc(fmtAchat(parseAchat(b.achat)) || b.achat) : ''}</div>${b.phrase ? `<q>${esc(b.phrase)}</q>` : ded ? '' : '<div class="d">Écris ta phrase sur ce livre plus bas : elle s\'affichera ici.</div>'}<div class="e">${starText(n)}</div></div></div></button>
    <p class="fhint">${flipHint(ded)}</p>
    <h1>${esc(b.titre)}</h1><p class="fmeta">${esc(meta)}${cur && cur.d ? ' · commencé ' + (cur.d === today() ? 'aujourd\'hui' : 'le ' + fmtDate(cur.d)) : ''}</p>
    ${ficheTagsHTML(b)}
    <div class="btns">${primary}</div>
    <div class="stars"><span>Ma note${n ? ' <b>' + String(n).replace('.', ',') + '</b>' : ''}</span><div>${[1, 2, 3, 4, 5].map(i => `<button data-act="star" data-v="${i}" class="${i <= n ? 'on' : i - .5 === n ? 'half' : ''}" aria-label="${i} sur 5 (touche la moitié gauche pour ${i - .5})">${STAR}<span class="sf">${STAR}</span></button>`).join('')}</div></div>
    <label for="phrase">Ma phrase sur ce livre</label><textarea id="phrase" class="voice" rows="2" maxlength="280" placeholder="Ce que j'en retiens, en une phrase">${esc(b.phrase)}</textarea>
    <div class="kv">
      ${wish ? '' : `<div><span>Rangé à</span><select id="f-lieu">${lieux().map(l => `<option${l === b.lieu ? ' selected' : ''}>${esc(l)}</option>`).join('')}${b.lieu ? '' : '<option selected value="">Choisir</option>'}</select></div>
      <div><span>Emplacement</span><input id="f-emp" type="text" list="f-emps" value="${esc(b.emplacement)}" placeholder="salon, étagère 3" autocomplete="off"><datalist id="f-emps">${emps(b.lieu).map(e => `<option value="${esc(e)}">`).join('')}</datalist></div>`}
      <div><span>Édition</span><select id="f-ed">${EDITIONS.concat(EDITIONS.includes(b.edition || '') ? [] : [b.edition]).map(e => `<option value="${esc(e)}"${e === (b.edition || '') ? ' selected' : ''}>${esc(e || 'Normale')}</option>`).join('')}</select></div>
      <div><span>Type</span><select id="f-type">${TYPES.concat(TYPES.includes(b.type) ? [] : [b.type]).map(t => `<option${t === b.type ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
      <div><span>${parseAchat(b.achat).offert ? 'Cadeau' : 'Achat'}</span><button class="kvb" data-act="achat">${b.achat ? esc(fmtAchat(parseAchat(b.achat)) || b.achat) : 'Où, quand, combien'}</button></div>
      ${b.isbn && !/^inconnu/.test(b.isbn) ? `<div><span>ISBN</span><span>${esc(b.isbn)}</span></div>` : ''}
    </div>
    ${wish ? '' : ded ? `<label>Dédicace</label><div class="dedc">${ded.p ? `<button class="dedt" data-act="dphoto" data-id="${esc(b.id)}" aria-label="Agrandir la photo"><img src="${esc(ded.p)}" alt="" referrerpolicy="no-referrer"></button>` : ''}<div><b>${esc(ded.par ? 'Par ' + ded.par : 'Dédicacé')}</b><span>${esc([ded.ou, monthText(ded.q)].filter(Boolean).join(', ') || 'Lieu et date non précisés')}</span></div><button class="btn line" data-act="ded">Modifier</button></div>`
      : `<button class="btn line dedadd" data-act="ded">${IC.camera}Ajouter une dédicace</button>`}
    ${oldNote ? `<label>Note</label><p class="oldnote">${esc(oldNote)}</p>` : ''}
    ${rs.length ? `<label>Mes lectures</label><div class="reads">${rs.map((r, i) => `<div class="read">
      <div><label for="rd${i}">Début</label><input id="rd${i}" type="date" data-ri="${i}" data-rf="d" value="${r.d && r.d.length === 10 ? r.d : ''}"></div>
      <div>${r.e === 'encours' ? '<label>Fin</label><input type="text" value="en cours" disabled>' : r.e === 'abandon' ? '<label>Fin</label><input type="text" value="abandonné" disabled>'
        : `<label for="rf${i}">Fin</label><input id="rf${i}" type="${r.f && r.f.length === 7 ? 'month' : r.f && r.f.length === 4 ? 'number' : 'date'}" data-ri="${i}" data-rf="f" value="${esc(r.f)}">`}</div>
      <button class="x" data-act="delread" data-v="${i}" aria-label="Supprimer cette lecture">×</button></div>`).join('')}</div>` : ''}
    ${alsoG.length ? `<label>Aussi de ${esc((b.auteur || '').split(',')[0])} dans ta collection</label><div class="res also">${alsoG.map(g => bookHTML(g.books.find(current) || g.first, { badge: badgeOf(g), act: g.books.length > 1 ? 'series' : 'open', key: g.key })).join('')}</div>` : ''}
    <div class="btns">${sk ? `<button class="btn line" data-act="series" data-key="${esc(sk)}">Toute la série</button>` : ''}<button class="btn line" data-act="cover">Changer la couverture</button>${wish ? '' : '<button class="btn line" data-act="towish">Mettre en envie</button>'}<button class="btn danger" data-act="delete">Supprimer</button></div>
  </div>`;
  if (S.guest) guestFiche(f);
  if (keepScroll) f.scrollTop = top;
  f.style.setProperty('--tint', tints[(b.couverture || '').slice(0, 120) + (b.couverture || '').length] || shade(hashColor(b.titre)));
  tintOf(b).then(c => { if (ficheId === b.id) { f.style.setProperty('--tint', c); f.style.setProperty('--tintdark', c); document.querySelector('meta[name=theme-color]').content = c; } });
}
/* Lien visiteur : les champs deviennent du texte, les cases vides disparaissent. */
function guestFiche(f) {
  f.querySelectorAll('.kv > div').forEach(row => {
    const c = row.querySelector('select,input'), v = c ? (c.tagName === 'SELECT' ? (c.value ? c.options[c.selectedIndex].text : '') : c.value) : '';
    if (!c || !v || v === 'Normale') return row.remove();
    c.replaceWith(Object.assign(document.createElement('span'), { textContent: v }));
  });
  f.querySelectorAll('.read').forEach(r => { const d = r.querySelector('[data-rf=d]'), e = r.querySelector('[data-rf=f]'), txt = r.querySelector('input[disabled]');
    r.outerHTML = `<p class="gread">${d && d.value ? 'Commencé le ' + esc(fmtDate(d.value)) : ''}${e && e.value ? (d && d.value ? ', fini ' : 'Fini ') + (e.value.length === 10 ? 'le ' : '') + esc(fmtDate(e.value)) : txt ? ' · ' + esc(txt.value) : ''}</p>`; });
}
/* v4.6 : notes en demi-étoiles (« 3.5 »). */
const STAR = '<svg viewBox="0 0 24 24"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8 6.8 19.6l1-5.8-4.3-4.1 5.9-.8z"/></svg>';
const starsOf = b => Math.max(0, Math.min(5, Math.round((parseFloat(String((b && b.etoiles) || '').replace(',', '.')) || 0) * 2) / 2));
const starText = n => n ? '★'.repeat(Math.floor(n)) + (n % 1 ? '½' : '') : '';
const flipHint = ded => ficheBack ? 'Touche pour revenir à la couverture' : ded ? 'Touche la couverture pour voir la dédicace' : 'Touche la couverture pour la retourner';
function setReads(b, arr, msg) {
  const f = readsPatch(arr);
  if (inPile(b) && arr.some(r => r.e === 'encours' || (r.e === 'lu' && r.f === today()))) { f.pile = ''; setTimeout(() => pileSet(pileList().map(x => x.id)), 0); }
  patch(b.id, f, msg);
}
/* Emplacements déjà utilisés dans un lieu, les plus fréquents d'abord. */
function emps(lieu) {
  const c = {}; owned().forEach(b => { if (b.emplacement && (!lieu || b.lieu === lieu)) c[b.emplacement] = (c[b.emplacement] || 0) + 1; });
  return Object.keys(c).sort((a, b) => c[b] - c[a]);
}

/* ================= Panneaux ================= */
const sheet = $('#sheet');
function openSheet(html) { sheet.innerHTML = `<div class="panel" role="dialog" aria-modal="true"><button class="sx" data-act="sclose" aria-label="Fermer">${IC.x}</button>${html}</div>`; sheet.hidden = false; history.pushState({ o: 'sheet' }, ''); }
function closeSheet(fromPop) { if (sheet.hidden) return; sheet.hidden = true; sheet.innerHTML = ''; if (!fromPop && history.state && history.state.o === 'sheet') goBack(); }
sheet.addEventListener('click', e => { if (e.target === sheet) closeSheet(); });
/* Bouton retour du téléphone : on ferme la couche du dessus, une seule. */
let skipPop = 0;
function goBack() { skipPop++; history.back(); }
window.addEventListener('popstate', () => {
  if (skipPop) { skipPop--; return; }
  if (window.Scan && Scan.isOpen()) return Scan.close('pop');
  if (window.Isbn && Isbn.isOpen()) return Isbn.close('pop');
  if (!sheet.hidden) return closeSheet(true);
  if ($('.tri')) return closeTri(true);
  if ($('.fiche')) closeFiche(true);
});
/* v4.6 : sur iPhone, l'appli installée n'a pas de geste « retour ». On en ajoute deux :
   glisser depuis le bord gauche (comme Safari) ferme la couche du dessus ; tirer un panneau vers le bas le ferme. */
function closeTop() {
  if (window.Isbn && Isbn.isOpen()) return Isbn.close();
  if (window.Scan && Scan.isOpen()) return Scan.close();
  if (!sheet.hidden) return closeSheet();
  if ($('.tri')) return closeTri();
  if ($('.fiche')) return closeFiche();
  if (['covers', 'valise', 'settings'].includes(S.tab)) { S.tab = S.tab === 'settings' && S.prevTab && S.prevTab !== 'settings' ? S.prevTab : S.tab === 'settings' ? 'bilan' : 'lib'; window.scrollTo(0, 0); return render(); }
}
(() => {
  let g = null;
  document.addEventListener('touchstart', e => {
    const t = e.touches[0]; if (e.touches.length > 1) { g = null; return; }
    const panel = e.target.closest && e.target.closest('#sheet .panel');
    if (t.clientX < 24) g = { k: 'edge', x: t.clientX, y: t.clientY, el: !sheet.hidden ? $('#sheet .panel') : $('.fiche') || null };
    else if (panel && panel.scrollTop <= 0 && !e.target.closest('input,textarea,select')) g = { k: 'down', x: t.clientX, y: t.clientY, el: panel };
    else g = null;
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (!g) return; const t = e.touches[0], dx = t.clientX - g.x, dy = t.clientY - g.y;
    if (g.k === 'edge') { if (Math.abs(dy) > 60 && Math.abs(dy) > dx) { g = null; return; } if (g.el && dx > 0) g.el.style.transform = `translateX(${dx}px)`; g.dx = dx; }
    else { if (dy < 0 || (g.el.scrollTop > 0)) { g.el.style.transform = ''; g = null; return; } g.el.style.transform = `translateY(${dy}px)`; g.dy = dy; }
  }, { passive: true });
  document.addEventListener('touchend', () => {
    if (!g) return; const el = g.el, go = g.k === 'edge' ? g.dx > 80 : g.dy > 110;
    if (el) { el.style.transition = 'transform .18s'; el.style.transform = go ? (g.k === 'edge' ? 'translateX(100%)' : 'translateY(100%)') : ''; setTimeout(() => { if (el.isConnected) { el.style.transition = ''; if (!go) el.style.transform = ''; } }, 200); }
    if (go) setTimeout(closeTop, el ? 150 : 0);
    g = null;
  });
})();
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (window.Isbn && Isbn.isOpen()) Isbn.close(); else if (window.Scan && Scan.isOpen()) Scan.close(); else if (!sheet.hidden) closeSheet(); else if ($('.tri')) closeTri(); else closeFiche(); } });

/* ---------- Recherche de couvertures (depuis le téléphone, sinon via Apps Script) ---------- */
async function searchBooks(query) {
  query = query.trim(); if (!query) return [];
  const isbn = query.replace(/[-\s]/g, ''), isIsbn = /^(\d{9}[\dXx]|\d{13})$/.test(isbn);
  const out = [], seen = new Set();
  const push = o => { if (o.couverture && !seen.has(o.couverture)) { seen.add(o.couverture); out.push(o); } };
  const get = u => fetch(u).then(r => r.ok ? r.json() : null).catch(() => null);
  const [g, ol] = await Promise.all([
    get('https://www.googleapis.com/books/v1/volumes?maxResults=20&printType=books&q=' + encodeURIComponent(isIsbn ? 'isbn:' + isbn : query)),
    get('https://openlibrary.org/search.json?limit=15&fields=title,author_name,cover_i,isbn&' + (isIsbn ? 'isbn=' + isbn : 'q=' + encodeURIComponent(query)))
  ]);
  ((g && g.items) || []).forEach(it => {
    const v = it.volumeInfo || {}, img = v.imageLinks && (v.imageLinks.thumbnail || v.imageLinks.smallThumbnail);
    const ids = v.industryIdentifiers || [], is = (ids.find(i => i.type === 'ISBN_13') || ids.find(i => i.type === 'ISBN_10') || {}).identifier || '';
    if (img) push({ titre: v.title + (v.subtitle ? ' : ' + v.subtitle : ''), auteur: (v.authors || []).join(', '), couverture: img.replace('http:', 'https:').replace('&edge=curl', '').replace('zoom=1', 'zoom=2'), isbn: is, src: 'Google' });
  });
  ((ol && ol.docs) || []).forEach(d => { if (d.cover_i) push({ titre: d.title, auteur: (d.author_name || []).join(', '), couverture: 'https://covers.openlibrary.org/b/id/' + d.cover_i + '-L.jpg', isbn: (d.isbn || []).find(x => /^97[89]/.test(x)) || (d.isbn || [])[0] || '', src: 'Open Library' }); });
  if (!g && !ol && S.cfg) { try { (await call('search', [query])).forEach(push); } catch (e) {} }
  return out.slice(0, 24);
}
const resHTML = (rs, act) => rs.length ? `<div class="res">${rs.map((r, i) => `<button class="book" data-act="${act}" data-v="${i}">${coverHTML({ titre: r.titre, couverture: r.couverture })}<div class="ttl">${esc(r.titre)}</div><div class="au">${esc(r.auteur)}</div></button>`).join('')}</div>` : '';

/* ---------- Ajouter ---------- */
let addS = null;
function openAdd(pre) {
  addS = Object.assign({ statut: S.tab === 'envies' ? 'wishlist' : 'possede', q: '', res: [], pick: null, msg: '' }, pre || {});
  openSheet('<div id="addp"></div>'); drawAdd();
  if (addS.q) runAddSearch();
}
function drawAdd() {
  const p = $('#addp'); if (!p) return;
  const a = addS;
  if (a.pick) {
    const r = a.pick, dup = findDup(r.titre, r.tome, r.isbn);
    p.innerHTML = `<h3>${a.statut === 'wishlist' ? 'Ajouter à tes envies' : 'Ajouter à ta bibliothèque'}</h3>
      <div style="display:flex;gap:16px;margin-top:14px;align-items:flex-start"><div style="width:92px;flex:none">${coverHTML({ titre: r.titre, couverture: r.couverture })}</div>
      <div style="flex:1"><label for="a-t" style="margin-top:0">Titre</label><input id="a-t" type="text" value="${esc(r.titre)}">
      <button class="btn line" data-act="ascan" style="min-height:40px;margin-top:10px;font-size:14px;width:100%">${a.scan ? 'Rescanner la couverture' : r.couverture ? 'Scanner plutôt le livre' : 'Scanner la couverture'}</button></div></div>
      <div class="pair"><div><label for="a-to">Tome</label><input id="a-to" type="text" value="${esc(r.tome || '')}" placeholder="aucun"></div><div><label for="a-ty">Type</label><select id="a-ty">${TYPES.map(t => `<option${t === (r.type || 'BD') ? ' selected' : ''}>${t}</option>`).join('')}</select></div></div>
      <label for="a-au">Auteur(s)</label><input id="a-au" type="text" value="${esc(r.auteur)}">
      ${a.statut === 'wishlist' ? '' : `<label>Rangé à</label><div class="seg">${lieux().map(l => `<button data-act="alieu" data-v="${esc(l)}" class="${(a.lieu || S.lieuDefault) === l ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>`}
      ${dup ? `<p class="msg" style="color:var(--warm)">Tu as déjà « ${esc(dup.titre)}${dup.tome ? ' ' + esc(dup.tome) : ''} »${dup.statut === 'wishlist' ? ' dans tes envies' : dup.lieu ? ' à ' + esc(dup.lieu) : ''}.</p>` : ''}
      <div class="btns"><button class="btn alt" data-act="aback">Retour</button><button class="btn" data-act="asave">Ajouter</button></div>`;
    return;
  }
  p.innerHTML = `<h3>Ajouter un livre</h3>
    <div class="seg" style="margin-top:14px"><button data-act="astat" data-v="possede" class="${a.statut === 'possede' ? 'on' : ''}">Je l'ai</button><button data-act="astat" data-v="wishlist" class="${a.statut === 'wishlist' ? 'on' : ''}">Je le veux</button></div>
    <form id="aform" style="display:flex;gap:8px;margin-top:12px"><input id="a-q" type="search" placeholder="Titre, auteur ou ISBN" value="${esc(a.q)}" autocomplete="off" aria-label="Rechercher un livre"><button class="btn" type="submit">Chercher</button></form>
    <div class="btns" style="margin-top:10px"><button class="btn alt" data-act="${a.statut === 'wishlist' ? 'sshop' : 'sinv'}">Scanner</button><button class="btn line" data-act="amanual">Sans recherche</button></div>
    <p class="hint" style="padding:8px 0 0">La caméra ne s'ouvre pas ? <label class="linkish">Prends le code-barres en photo<input type="file" accept="image/*" capture="environment" id="a-scan" hidden></label>.</p>
    <p class="msg">${esc(a.msg)}</p>${resHTML(a.res, 'apick')}`;
}
async function runAddSearch() {
  addS.msg = 'Recherche…'; addS.res = []; drawAdd();
  addS.res = await searchBooks(addS.q);
  addS.msg = addS.res.length ? 'Touche la bonne édition.' : 'Rien trouvé. Essaie un autre titre, ou ajoute-le sans recherche.';
  drawAdd();
}
function findDup(titre, tome, isbn) {
  const k = norm(titre);
  return S.books.find(b => (isbn && b.isbn === isbn) || (norm(b.titre) === k && String(b.tome || '') === String(tome || '')));
}
function splitTome(t) {
  const m = String(t).match(/^(.*?)[\s,.\-:]+(?:t(?:ome)?\.?\s*)?(\d{1,3})$/i);
  return m && m[1].length > 2 ? { titre: m[1].trim(), tome: m[2] } : { titre: t, tome: '' };
}

/* ---------- Changer la couverture ---------- */
let covS = null;
function openCover(b) {
  covS = { id: b.id, q: [b.titre, b.tome && !/int[ée]grale/i.test(b.tome) ? b.tome : '', (b.auteur || '').split(',')[0]].filter(Boolean).join(' '), res: [], msg: '' };
  openSheet('<div id="covp"></div>'); drawCover(); runCoverSearch();
}
function drawCover() {
  const p = $('#covp'); if (!p) return;
  p.innerHTML = `<h3>Changer la couverture</h3>
    <form id="cform" style="display:flex;gap:8px;margin-top:14px"><input id="c-q" type="search" value="${esc(covS.q)}" aria-label="Rechercher une couverture"><button class="btn" type="submit">Chercher</button></form>
    <div class="btns" style="margin-top:10px"><button class="btn alt" data-act="cscan">Scanner le livre</button><label class="btn line file" style="margin:0">Image ou PDF<input type="file" accept="image/*,application/pdf" id="c-file"></label></div>
    <div class="btns" style="margin-top:8px"><button class="btn line" data-act="cnone" style="flex:0 1 auto">Pas de couverture</button></div>
    <p class="msg">${esc(covS.msg)}</p>${resHTML(covS.res, 'cpick')}`;
}
async function runCoverSearch() { covS.msg = 'Recherche…'; drawCover(); covS.res = await searchBooks(covS.q); covS.msg = covS.res.length ? 'Touche la bonne couverture.' : 'Rien trouvé : essaie l\'ISBN, ou scanne le livre.'; drawCover(); }
/* ================= Couvertures propres : recherche auto, tri, scan ================= */
/* État d'une couverture : ok (validée ou scannée), check (trouvée, à vérifier), photo (ancienne photo), missing, none. */
function covState(b) {
  if (b.couverture === 'aucune') return 'none';
  if (!okCover(b.couverture)) return 'missing';
  if (b.verifie === 'garde' || b.verifie === 'scan') return 'ok';
  if (/^data:/.test(b.couverture)) return 'photo';
  return b.verifie === 'oui' ? 'ok' : 'check';
}
const STOP = new Set(['le', 'la', 'les', 'l', 'de', 'des', 'du', 'd', 'un', 'une', 'et', 'the', 'a', 'of', 'en', 'au', 'aux', 'tome', 't']);
const lastName = a => { const p = norm(String(a || '').split(/,|&| et /)[0]).split(' ').filter(Boolean); return p.length ? p[p.length - 1] : ''; };
function scoreCand(b, r) {
  const bt = norm(b.titre).split(' ').filter(w => w.length > 1 && !STOP.has(w));
  const rt = ' ' + norm(r.titre) + ' ';
  let s = bt.length ? bt.filter(w => rt.includes(' ' + w + ' ')).length / bt.length : 0;
  const n = tomeNum(b.tome);
  if (n != null) {
    const nums = (norm(r.titre).match(/\b\d{1,3}\b/g) || []).map(Number);
    s += nums.includes(n) ? 0.5 : nums.length ? -0.6 : -0.15;
  }
  const al = lastName(b.auteur);
  if (al && al.length > 2 && norm(r.auteur).includes(al)) s += 0.3;
  if (b.isbn && r.isbn && r.isbn === b.isbn) s += 2;
  return s;
}
function isbn10(i) {
  i = String(i || '').replace(/[^0-9X]/gi, '');
  if (/^\d{9}[\dX]$/i.test(i)) return i.toUpperCase();
  if (!/^978\d{10}$/.test(i)) return '';
  const core = i.slice(3, 12); let s = 0; for (let k = 0; k < 9; k++) s += (10 - k) * +core[k];
  const c = (11 - s % 11) % 11; return core + (c === 10 ? 'X' : c);
}
/* Charge une image pour vérifier qu'elle existe vraiment (et mesurer sa taille). */
function probe(url, ms) {
  return new Promise(res => {
    const i = new Image(); let done = false;
    const end = v => { if (!done) { done = true; clearTimeout(t); res(v); } };
    const t = setTimeout(() => end(null), ms || 8000);
    i.referrerPolicy = 'no-referrer';
    i.onload = () => end(i.naturalWidth > 40 && i.naturalHeight > 40 ? { w: i.naturalWidth, h: i.naturalHeight } : null);
    i.onerror = () => end(null);
    i.src = url;
  });
}
const coverCache = new Map();
function findCovers(b) {
  if (coverCache.has(b.id)) return coverCache.get(b.id);
  const p = (async () => {
    const au = (b.auteur || '').split(',')[0].trim();
    const tome = b.tome && !/int[ée]grale/i.test(b.tome) ? b.tome : '';
    let rs = /^97[89]\d{10}$/.test(b.isbn || '') ? await searchBooks(b.isbn) : [];
    rs = rs.concat(await searchBooks([b.titre, tome, au].filter(Boolean).join(' ')));
    if (rs.length < 4) rs = rs.concat(await searchBooks([b.titre, tome].filter(Boolean).join(' ')));
    rs.forEach(r => r.score = scoreCand(b, r));
    rs.sort((x, y) => y.score - x.score);
    // Par ISBN : Open Library et Amazon ont souvent une image plus grande et plus fidèle.
    const isbns = [];
    if (b.isbn && /^\d{9,13}X?$/i.test(b.isbn)) isbns.push({ i: b.isbn, s: 2.6 });
    rs.slice(0, 3).forEach(r => { if (r.isbn && r.score >= 0.9 && !isbns.some(x => x.i === r.isbn)) isbns.push({ i: r.isbn, s: r.score + 0.05 }); });
    isbns.forEach(x => {
      rs.push({ titre: b.titre, auteur: b.auteur, isbn: x.i, src: 'Open Library', score: x.s, couverture: 'https://covers.openlibrary.org/b/isbn/' + x.i + '-L.jpg?default=false' });
      const ten = isbn10(x.i); if (ten) rs.push({ titre: b.titre, auteur: b.auteur, isbn: x.i, src: 'Amazon', score: x.s + 0.02, couverture: 'https://images-na.ssl-images-amazon.com/images/P/' + ten + '.01.LZZZZZZZ.jpg' });
    });
    const seen = new Set(), list = rs.filter(r => r.couverture !== b.couverture && !seen.has(r.couverture) && seen.add(r.couverture)).slice(0, 12);
    const sizes = await Promise.all(list.map(r => probe(r.couverture, 9000)));
    return list.map((r, k) => Object.assign(r, sizes[k] || {}, { ok: !!sizes[k] }))
      .filter(r => r.ok && r.h / r.w > 1.05 && r.h / r.w < 1.75)
      .map(r => Object.assign(r, { rank: r.score + Math.min(r.w, 500) / 500 * 0.25 }))
      .sort((x, y) => y.rank - x.rank).slice(0, 6);
  })().catch(() => []);
  coverCache.set(b.id, p);
  return p;
}

/* ---------- Enregistrer une couverture scannée (Google Drive en HD, sinon dans le Sheet) ---------- */
function sizedCanvas(c, long) {
  const k = Math.min(1, long / Math.max(c.width, c.height)); if (k === 1) return c;
  const o = document.createElement('canvas'); o.width = Math.round(c.width * k); o.height = Math.round(c.height * k);
  const x = o.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, o.width, o.height); return o;
}
function smallCover(c) {
  let w = 420, q = .82, out = '';
  for (let i = 0; i < 8; i++) { out = sizedCanvas(c, w * c.height / c.width > w ? w * c.height / c.width : w).toDataURL('image/jpeg', q); if (out.length < 46000) break; w = Math.round(w * .88); q = Math.max(.5, q - .05); }
  return out;
}
async function driveUrl(id) {
  const urls = ['https://lh3.googleusercontent.com/d/' + id + '=w1200', 'https://drive.google.com/thumbnail?id=' + id + '&sz=w1200'];
  for (const wait of [0, 2500, 6000]) {
    if (wait) await new Promise(r => setTimeout(r, wait));
    for (const u of urls) if (await probe(u, 8000)) return u;
  }
  return '';
}
async function saveCover(id, canvas, quiet) {
  const b = byId(id); if (!b) return;
  const small = smallCover(canvas);
  Object.assign(b, { couverture: small, verifie: 'scan' }); save(); render(); refreshFiche(); renderTriIfOpen();
  if (!quiet) toast('Couverture enregistrée');
  let url = '';
  try {
    const big = sizedCanvas(canvas, 1500).toDataURL('image/jpeg', .87);
    const r = await call('upload', [big.split(',')[1], (b.titre + (b.tome ? ' ' + b.tome : '')).slice(0, 80)]);
    if (r && r.id) url = await driveUrl(r.id);
  } catch (e) {}
  if (!byId(id)) return;
  patch(id, { couverture: url || small, verifie: 'scan' });
}
function scanFor(b, extra) {
  if (!b) return;
  if (!sheet.hidden) closeSheet();
  Scan.open(Object.assign({ title: b.titre + (b.tome ? ' · ' + (/^\d/.test(b.tome) ? 'tome ' : '') + b.tome : ''), subtitle: b.auteur || '', onDone: c => saveCover(b.id, c) }, extra || {}));
}

/* ---------- Recherche automatique pour tous les livres sans couverture ---------- */
const AF = { run: false, done: 0, total: 0, found: 0 };
async function autoFill() {
  const list = S.books.filter(b => covState(b) === 'missing');
  if (!list.length) return toast('Tous tes livres ont déjà une couverture.');
  Object.assign(AF, { run: true, done: 0, total: list.length, found: 0 }); render();
  let ops = [];
  const send = () => { if (ops.length) { enqueue('batch', [ops]); ops = []; } };
  const worker = async () => {
    while (AF.run && list.length) {
      const b = list.shift();
      const cs = await findCovers(b), best = cs[0];
      if (best && best.score >= 0.95 && covState(b) === 'missing' && byId(b.id)) {
        const f = { couverture: best.couverture, verifie: '' }; if (best.isbn && !b.isbn) f.isbn = best.isbn;
        Object.assign(b, f); ops.push({ a: 'update', args: [b.id, f] }); AF.found++;
        if (ops.length >= 12) send();
      }
      AF.done++; afProgress();
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  send(); save();
  const stopped = !AF.run; AF.run = false; render();
  toast((stopped ? 'Recherche arrêtée : ' : 'Terminé : ') + AF.found + ' couverture' + (AF.found > 1 ? 's' : '') + ' trouvée' + (AF.found > 1 ? 's' : '') + '. Passe-les en revue dans le tri.');
}
function afProgress() {
  const m = $('#afm'), t = $('#aft'); if (!m || !t) return;
  m.style.width = (AF.done / Math.max(1, AF.total) * 100) + '%';
  t.textContent = AF.done + ' sur ' + AF.total + ' · ' + AF.found + ' trouvée' + (AF.found > 1 ? 's' : '');
}

/* ---------- Écran « Couvertures » ---------- */
const COVLAB = { ok: 'propres', check: 'à vérifier', photo: 'anciennes photos', missing: 'sans couverture', none: 'sans image voulue' };
const COVCOL = { ok: 'var(--ink)', check: 'var(--acc)', photo: 'var(--warm)', missing: 'var(--faint)', none: 'var(--line)' };
function covCounts() { const c = { ok: 0, check: 0, photo: 0, missing: 0, none: 0 }; S.books.forEach(b => c[covState(b)]++); return c; }
function triQueue(kind) {
  const order = { check: 0, photo: 1, missing: 2 };
  return S.books.filter(b => kind === 'all' ? order[covState(b)] != null : covState(b) === kind)
    .sort((a, b) => (order[covState(a)] - order[covState(b)]) || norm(a.titre).localeCompare(norm(b.titre)) || tsort(a.tome).localeCompare(tsort(b.tome)))
    .map(b => b.id);
}
function nudgeHTML() {
  const c = covCounts(), n = c.check + c.photo + c.missing; if (!n || !S.books.length) return '';
  const sample = S.books.filter(b => covState(b) !== 'ok' && okCover(b.couverture)).slice(0, 3);
  return `<button class="nudge" data-act="covers">${sample.length ? `<span class="stackmini">${sample.map(b => coverHTML(b)).join('')}</span>` : ''}<span style="flex:1;margin-left:${sample.length ? 12 : 0}px"><b>Couvertures à arranger</b><span>${n} livre${n > 1 ? 's' : ''} : ${[c.missing && c.missing + ' sans', c.photo && c.photo + ' en photo', c.check && c.check + ' à vérifier'].filter(Boolean).join(', ')}</span></span><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button>`;
}
function renderCovers() {
  const c = covCounts(), tot = S.books.length || 1, todo = c.check + c.photo + c.missing;
  const sec = (k, title, help) => {
    const ids = triQueue(k); if (!ids.length) return '';
    return `<h2>${title} <span style="color:var(--faint);font-weight:500">${ids.length}</span></h2><p class="hint">${help}</p><div class="minigrid">${ids.map(id => { const b = byId(id); return bookHTML(b, { act: 'tri' }).replace('data-act="tri"', `data-act="tri" data-v="all"`); }).join('')}</div>`;
  };
  app.innerHTML = header('Couvertures', `<button class="round" data-act="covclose" aria-label="Fermer"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>`) +
    `<p class="sub">${c.ok} sur ${S.books.length} sont propres <span id="sync" class="sync"></span></p>` +
    `<div class="covbar">${['ok', 'check', 'photo', 'missing', 'none'].map(k => c[k] ? `<i style="width:${c[k] / tot * 100}%;background:${COVCOL[k]}"></i>` : '').join('')}</div>` +
    `<div class="covleg">${['ok', 'check', 'photo', 'missing', 'none'].filter(k => c[k]).map(k => `<span style="--c:${COVCOL[k]}"><b>${c[k]}</b> ${COVLAB[k]}</span>`).join('')}</div>` +
    (c.missing || AF.run ? `<div class="covact"><b>1. Recherche automatique</b><p>${AF.run ? 'Je cherche sur Google Books, Open Library et Amazon. Tu peux continuer à utiliser l\'appli.' : `Je cherche une couverture pour ${c.missing > 1 ? `les ${c.missing} livres qui n'en ont pas` : 'le livre qui n\'en a pas'}, et je garde la plus sûre. Tu vérifies ensuite.`}</p>
      ${AF.run ? `<div class="meter"><i id="afm" style="width:${AF.done / Math.max(1, AF.total) * 100}%"></i></div><p id="aft" class="msg"></p>` : ''}
      <div class="btns"><button class="btn${AF.run ? ' alt' : ''}" data-act="autofill">${AF.run ? 'Arrêter' : 'Lancer la recherche'}</button></div></div>` : '') +
    (todo ? `<div class="covact"><b>${c.missing || AF.run ? '2. ' : ''}Tri, livre par livre</b><p>Pour chaque livre : garde la couverture, choisis-en une meilleure, ou scanne le livre. Les meilleures images sont proposées en premier.</p>
      <div class="btns"><button class="btn" data-act="tristart">Commencer le tri (${todo})</button></div></div>`
      : `<div class="empty"><b>Tout est propre</b>Chaque livre a une couverture validée. Pour en changer une, ouvre le livre puis « Changer la couverture ».</div>`) +
    sec('check', 'À vérifier', 'Trouvées automatiquement : un coup d\'œil suffit.') +
    sec('photo', 'Tes anciennes photos', 'À remplacer par une image propre ou un scan.') +
    sec('missing', 'Sans couverture', 'Rien trouvé pour l\'instant : un scan fera l\'affaire.') +
    `<h2>Bien scanner</h2><p class="hint" style="font-size:14px;line-height:1.5">Pose le livre à plat sur un fond uni et plus sombre que lui (table, parquet, tissu), près d'une fenêtre, sans flash. Tiens le téléphone bien au-dessus : l'appli trouve les bords, redresse l'image et corrige la lumière. Tu peux aussi importer une image ou un PDF que tu as trouvé.</p>`;
  afProgress();
}

/* ---------- Le tri ---------- */
let T = null;
function openTri(queue, i) {
  if (!queue.length) return toast('Rien à trier.');
  T = { queue, i: i || 0, sel: null };
  const el = document.createElement('div'); el.className = 'tri'; document.body.appendChild(el); document.body.style.overflow = 'hidden';
  history.pushState({ o: 'tri' }, '');
  drawTri();
}
function closeTri(fromPop) {
  const el = $('.tri'); if (!el) return;
  el.remove(); $('.tri-bar') && $('.tri-bar').remove(); T = null; document.body.style.overflow = '';
  if (!fromPop && history.state && history.state.o === 'tri') goBack();
  render();
}
function renderTriIfOpen() { if (T && $('.tri')) drawTri(); }
function drawTri() {
  const el = $('.tri'); if (!el || !T) return;
  const b = byId(T.queue[T.i]);
  if (!b) return triNext();
  const st = covState(b), has = okCover(b.couverture);
  const id = b.id;
  const tileCov = (r, v, tag, foot) => `<button class="tile${T.sel === v ? ' sel' : ''}" data-act="tsel" data-v="${v}">${coverHTML({ titre: b.titre, tome: b.tome, auteur: b.auteur, couverture: r }, tag ? `<span class="tag">${tag}</span>` : '')}<small>${foot}</small></button>`;
  const cands = T.cands && T.cands.id === id ? T.cands.list : null;
  if (T.sel == null && has && st !== 'photo') T.sel = 'cur';
  el.innerHTML = `<div class="in">
    <div class="tri-top"><button class="back" style="color:var(--ink)" data-act="tclose"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>Couvertures</button><span class="tri-n">${T.i + 1} sur ${T.queue.length}</span></div>
    <span class="tri-state">${{ check: 'Trouvée automatiquement', photo: 'Ancienne photo', missing: 'Sans couverture', ok: 'Propre', none: 'Sans image' }[st]}</span>
    <h1>${esc(b.titre)}</h1><p class="fmeta">${esc([b.tome ? 'Tome ' + b.tome : '', b.auteur, b.statut === 'wishlist' ? 'envie' : b.lieu].filter(Boolean).join(' · '))}</p>
    <div class="tiles">
      ${has ? tileCov(b.couverture, 'cur', 'Actuelle', '<span>Garder</span>') : ''}
      ${cands ? cands.map((r, k) => tileCov(r.couverture, String(k), '', `<span>${esc(r.src || '')}</span>${r.w >= 400 ? '<em>HD</em>' : ''}`)).join('') : '<div class="tile"><div class="ph load"></div><small>Recherche…</small></div><div class="tile"><div class="ph load"></div><small>&nbsp;</small></div>'}
      <button class="tile" data-act="tscan"><div class="ph"><svg viewBox="0 0 24 24"><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M8 12h8"/></svg>Scanner</div><small>Avec la caméra</small></button>
      <label class="tile file"><div class="ph"><svg viewBox="0 0 24 24"><path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M5 14v5h14v-5"/></svg>Importer</div><small>Image ou PDF</small><input type="file" id="t-file" accept="image/*,application/pdf"></label>
    </div>
    ${cands && !cands.length ? '<p class="msg">Aucune image trouvée en ligne pour ce livre. Le scan est la meilleure option.</p>' : ''}
  </div>`;
  if (!$('.tri-bar')) document.body.insertAdjacentHTML('beforeend', '<div class="tri-bar"></div>');
  triBar();
  if (!cands) findCovers(b).then(list => { if (T && T.queue[T.i] === id) { T.cands = { id, list }; if (T.sel == null && list[0] && !has) T.sel = '0'; drawTri(); } });
  // On prépare les deux suivants pendant que tu choisis.
  T.queue.slice(T.i + 1, T.i + 3).forEach(n => { const x = byId(n); if (x) findCovers(x); });
}
function triBar() {
  const bar = $('.tri-bar'); if (!bar || !T) return;
  const label = T.sel === 'cur' ? 'Garder celle-ci' : T.sel != null ? 'Prendre celle-ci' : 'Choisis une image';
  bar.innerHTML = `${T.i > 0 ? '<button class="btn line" data-act="tprev" style="flex:0 0 auto">Précédent</button>' : ''}<button class="btn alt" data-act="tskip">Plus tard</button><button class="btn" data-act="tok"${T.sel == null ? ' disabled style="opacity:.4"' : ''}>${label}</button>`;
}
function triApply() {
  if (!T || T.sel == null) return;
  const b = byId(T.queue[T.i]); if (!b) return triNext();
  if (T.sel === 'cur') patch(b.id, { verifie: /^data:/.test(b.couverture) ? 'garde' : 'oui' });
  else {
    const r = T.cands && T.cands.list[+T.sel]; if (!r) return;
    const f = { couverture: r.couverture, verifie: 'oui' }; if (r.isbn && !b.isbn) f.isbn = r.isbn;
    patch(b.id, f);
  }
  triNext();
}
function triNext() {
  if (!T) return;
  T.i++; T.sel = null; T.cands = null;
  if (T.i >= T.queue.length) { closeTri(); toast('Tri terminé'); return; }
  $('.tri') && $('.tri').scrollTo(0, 0);
  drawTri();
}
function triScan(file) {
  if (!T) return;
  const b = byId(T.queue[T.i]); if (!b) return;
  scanFor(b, { file, subtitle: (T.i + 1) + ' sur ' + T.queue.length, onDone: c => { saveCover(b.id, c, true); toast('Scan enregistré'); triNext(); } });
}

/* ---------- Modifier ---------- */
function openEdit(b) {
  openSheet(`<h3>Modifier</h3><label for="e-t">Titre</label><input id="e-t" type="text" value="${esc(b.titre)}">
    <div class="pair"><div><label for="e-to">Tome</label><input id="e-to" type="text" value="${esc(b.tome)}"></div><div><label for="e-ty">Type</label><select id="e-ty">${TYPES.map(t => `<option${t === b.type ? ' selected' : ''}>${t}</option>`).join('')}</select></div></div>
    <label for="e-au">Auteur(s)</label><input id="e-au" type="text" value="${esc(b.auteur)}">
    <div class="btns"><button class="btn alt" data-act="sclose">Annuler</button><button class="btn" data-act="esave" data-id="${esc(b.id)}">Enregistrer</button></div>`);
}

/* ---------- Une série ---------- */
let serKey = null;
function openSeries(key) {
  if (!groupsOf(S.books).some(x => x.key === key)) return;
  serKey = key; openSheet('<div id="serp"></div>'); drawSeries();
}
function drawSeries() {
  const p = $('#serp'), g = groupsOf(S.books).find(x => x.key === serKey); if (!p || !g) return;
  const inf = sInfo(serKey), own = g.books.filter(b => b.statut !== 'wishlist').length, lus = g.books.filter(isRead).length;
  const miss = seriesMiss(g), tomed = !/^x\|/.test(serKey);
  const state = inf.n ? (own >= inf.n ? (inf.s === 'finie' ? 'Série complète' : 'Tu as tous les tomes parus') : own + ' sur ' + inf.n + ' tomes parus') : '';
  p.innerHTML = `<h3>${esc(g.first.titre)}</h3><p class="msg">${esc(g.first.auteur)}<br>${own} tome${own > 1 ? 's' : ''} possédé${own > 1 ? 's' : ''}, ${lus} lu${lus > 1 ? 's' : ''}${miss.length ? ' · il manque ' + ranges(miss) : ''}${state ? '<br><b>' + state + '</b>' : ''}</p>
    <div class="res">${g.books.map(b => bookHTML(b, { tag: b.statut === 'wishlist' ? 'Envie' : '' })).join('')}</div>
    ${tomed ? `<label>Où en est la série</label><div class="seg"><button data-act="serstat" data-v="encours" class="${inf.s === 'encours' ? 'on' : ''}">En cours</button><button data-act="serstat" data-v="finie" class="${inf.s === 'finie' ? 'on' : ''}">Terminée</button></div>
    <div class="pair" style="align-items:end"><div><label for="ser-n">Tomes parus</label><input id="ser-n" type="number" inputmode="numeric" min="1" max="999" value="${inf.n || ''}" placeholder="je ne sais pas"></div>
    <p class="hint" style="padding:0 0 12px">Les suggestions de tomes suivants s'arrêtent au dernier paru.</p></div>` : ''}
    <div class="btns"><button class="btn alt" data-act="seradd" data-key="${esc(serKey)}">Ajouter un tome</button></div>`;
}

/* ---------- Acheter un livre de ses envies ---------- */
function buy(b, quiet) {
  const lieu = S.lieuDefault;
  patch(b.id, { statut: 'possede', lieu, achat: b.achat || MOIS[new Date().getMonth()] + ' ' + new Date().getFullYear(), ajoute_le: today() }, quiet ? null : 'Rangé à ' + lieu);
}

/* ================= Valise : Strasbourg <-> Levallois ================= */
const otherLieu = l => l === 'Levallois' ? 'Strasbourg' : 'Levallois';
function saveValise() { store.set('valise', S.valise); }
function renderValise() {
  const V = S.valise, dest = V.dest, from = otherLieu(dest);
  V.ids = V.ids.filter(id => byId(id) && byId(id).statut !== 'wishlist');
  const bag = V.ids.map(byId);
  app.innerHTML = header('Valise', `<button class="round" data-act="vclose" aria-label="Fermer">${IC.x}</button>`) +
    `<p class="sub">Coche ce que tu emportes. À l'arrivée, un geste et tous ces livres changent de lieu. <span id="sync" class="sync"></span></p>` +
    `<div class="seg" style="margin:16px 20px 0"><button data-act="vdest" data-v="Levallois" class="${dest === 'Levallois' ? 'on' : ''}">Vers Levallois</button><button data-act="vdest" data-v="Strasbourg" class="${dest === 'Strasbourg' ? 'on' : ''}">Vers Strasbourg</button></div>` +
    `<h2>Dans la valise <span style="color:var(--faint);font-weight:500">${bag.length}</span></h2>` +
    (bag.length ? `<div class="grid">${bag.map(b => bookHTML(b, { act: 'vtog', inbag: true, tag: b.lieu === dest ? 'déjà là' : '' })).join('')}</div>
      <div class="btns" style="padding:0 20px;margin-top:4px"><button class="btn" data-act="vunpack">Je suis à ${esc(dest)} : ranger ${bag.length > 1 ? 'les ' + bag.length + ' livres' : 'ce livre'}</button></div>`
      : `<p class="hint">Touche un livre plus bas pour le mettre dans la valise.</p>`) +
    `<div class="tools" style="margin-top:22px"><label class="search"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input id="vq" type="search" placeholder="Chercher un livre à ${esc(from)}" value="${esc(S.vq)}" autocomplete="off" aria-label="Chercher un livre à emporter"></label></div>` +
    `<div id="vlist">${vlistHTML()}</div>`;
}
function vlistHTML() {
  const V = S.valise, from = otherLieu(V.dest), q = norm(S.vq);
  const src = owned().filter(b => b.lieu === from && !V.ids.includes(b.id));
  if (q) {
    const r = src.filter(b => norm([b.titre, b.auteur, b.tome, b.emplacement].join(' ')).includes(q));
    return r.length ? `<div class="grid">${r.map(b => bookHTML(b, { act: 'vtog' })).join('')}</div>` : `<p class="hint">Rien de tel à ${esc(from)}.</p>`;
  }
  const cur = src.filter(current);
  const dorm = src.filter(b => !isRead(b) && !current(b)).sort((a, b) => norm(a.titre).localeCompare(norm(b.titre)) || tsort(a.tome).localeCompare(tsort(b.tome)));
  const sec = (t, list, help) => list.length ? `<h2>${t} <span style="color:var(--faint);font-weight:500">${list.length}</span></h2>${help ? `<p class="hint">${help}</p>` : ''}<div class="grid">${list.map(b => bookHTML(b, { act: 'vtog' })).join('')}</div>` : '';
  return sec('En cours, à ' + esc(from), cur) +
    sec('Pas encore lus, à ' + esc(from), dorm, from === 'Levallois' ? 'Ce qui dort chez tes parents.' : 'De quoi lire là-bas.') ||
    `<p class="hint" style="margin-top:16px">Aucun livre en cours ou non lu à ${esc(from)}. Cherche un livre au-dessus pour l'ajouter quand même.</p>`;
}
function unpack() {
  const V = S.valise, dest = V.dest, books = V.ids.map(byId).filter(b => b && b.lieu !== dest);
  if (!books.length) { V.ids = []; saveValise(); return render(); }
  const before = books.map(b => ({ id: b.id, lieu: b.lieu, emplacement: b.emplacement || '' })), ids = V.ids.slice();
  const ops = books.map(b => { const f = { lieu: dest, emplacement: '' }; Object.assign(b, f); return { a: 'update', args: [b.id, f] }; });
  enqueue('batch', [ops]); V.ids = []; saveValise(); render();
  toast(books.length + (books.length > 1 ? ' livres rangés' : ' livre rangé') + ' à ' + dest, () => {
    const back = before.map(x => { const b = byId(x.id); if (b) Object.assign(b, { lieu: x.lieu, emplacement: x.emplacement }); return { a: 'update', args: [x.id, { lieu: x.lieu, emplacement: x.emplacement }] }; });
    enqueue('batch', [back]); V.ids = ids; saveValise(); render();
  });
}

/* ================= Réglages ================= */
function offText() {
  const o = S.offline;
  if (!('serviceWorker' in navigator)) return 'Pas disponible sur ce navigateur.';
  if (!o) return 'Pas encore enregistrées. Elles le seront à la prochaine ouverture avec du réseau.';
  return o.done + ' sur ' + o.total + ' couvertures gardées sur ce téléphone' + (o.done < o.total ? ' (les autres viendront à la prochaine ouverture).' : '.');
}
function renderSettings() {
  const n = S.books.length;
  app.innerHTML = header('Réglages', `<button class="round" data-act="setclose" aria-label="Fermer">${IC.x}</button>`) +
    `<h2>Lieu par défaut</h2><p class="hint">Là où vont les livres que tu achètes ou que tu ajoutes, sauf si tu choisis autre chose.</p>
     <div class="seg" style="margin:10px 20px 0">${lieux().map(l => `<button data-act="deflieu" data-v="${esc(l)}" class="${S.lieuDefault === l ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>` +
    `<h2>Hors ligne</h2><p class="hint" id="offc" style="font-size:14px">${offText()}</p>
     <div class="btns" style="padding:0 20px"><button class="btn alt" data-act="offsync">Mettre à jour maintenant</button></div>` +
    `<h2>Montrer ta bibliothèque</h2><p class="hint" style="font-size:14px">Un lien à envoyer par message à tes proches : ils voient tes étagères, la vitrine et tes lectures, sans rien pouvoir modifier. Tes notes, tes phrases et tes achats restent privés.</p>
     <div class="btns" style="padding:0 20px"><button class="btn alt" data-act="guestshare">${S.guestOn ? 'Renvoyer le lien visiteur' : 'Envoyer un lien visiteur'}</button>${S.guestOn ? '<button class="btn line" data-act="gueststop">Couper le lien</button>' : ''}</div>
     <h2>Sur un autre appareil</h2><p class="hint" style="font-size:14px">Ton lien de connexion personnel, pour ouvrir l'appli sur ton ordinateur ou un nouveau téléphone. Ne l'envoie qu'à toi : il permet de tout modifier.</p>
     <div class="btns" style="padding:0 20px"><button class="btn line" data-act="deviceshare">M'envoyer mon lien</button></div>` +
    `<h2>Sauvegardes</h2>` + backupsHTML() +
    `<p class="hint" style="font-size:14px;margin-top:14px">Une copie sur ton téléphone ou ton ordinateur :</p>
     <div class="btns" style="padding:0 20px;margin-top:8px"><button class="btn alt" data-act="export" data-v="csv">Tableau (CSV)</button><button class="btn line" data-act="export" data-v="json">Copie complète (JSON)</button></div>` +
    `<h2>Couvertures à l'abri</h2><p class="hint" style="font-size:14px" id="keepc">${keepText()}</p>
     ${outside().length || KEEP.run ? `<div class="btns" style="padding:0 20px"><button class="btn alt" data-act="keep"${canDo(4.6) ? '' : ' disabled'}>${KEEP.run ? 'Arrêter' : 'Les copier dans mon Drive'}</button></div>` : ''}` +
    `<h2>Ajouter beaucoup de livres</h2><p class="hint" style="font-size:14px">Colle une liste de titres ou un tableau : l'appli s'occupe du reste.</p>
     <div class="btns" style="padding:0 20px"><button class="btn line" data-act="import">Importer une liste</button></div>` +
    `<h2>Version</h2><p class="hint" style="font-size:14px">Appli ${VERSION}. Script Google : ${S.srv && S.srv !== 'old' ? 'version ' + esc(S.srv) + (scriptBehind() ? ', <b style="color:var(--warm)">à mettre à jour</b>' : ', à jour') : S.srv === 'old' ? '<b style="color:var(--warm)">ancienne version</b>' : 'pas encore vérifié'}.</p>` +
    (scriptBehind() || S.srv === 'old' ? `<div class="covact"><b>Mettre à jour le script, une dernière fois (5 minutes, sur ordinateur)</b><p>1. Ouvre ton projet sur script.google.com. 2. Remplace tout Code.gs par la nouvelle version du dépôt (dossier apps-script). 3. Déployer > Gérer les déploiements > crayon > Nouvelle version > Déployer. Le lien ne change pas. Ensuite, les nouvelles versions de l'appli n'auront plus besoin de cette étape.</p>
      <div class="btns"><a class="btn alt" href="https://github.com/BenjaminRoyerMuller/Biblioth-que-/blob/main/MISE-A-JOUR-v4.6.md" target="_blank" rel="noopener">Ouvrir le guide</a></div></div>` : '');
}
function download(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}
function exportBooks(kind) {
  const d = today();
  if (kind === 'json') return download('ma-bibliotheque-' + d + '.json', JSON.stringify({ version: VERSION, date: d, books: S.books, albums: S.albums, series: S.series }, null, 1), 'application/json');
  const cols = ['titre', 'tome', 'auteur', 'type', 'statut', 'lieu', 'emplacement', 'edition', 'etiquettes', 'dedicace', 'isbn', 'etoiles', 'phrase', 'achat', 'ajoute_le', 'lecture', 'couverture'];
  const cell = v => { v = String(v == null ? '' : v); if (/^data:/.test(v)) v = '(photo)'; return /[";\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  download('ma-bibliotheque-' + d + '.csv', '﻿' + [cols.join(';')].concat(S.books.map(b => cols.map(c => cell(c === 'dedicace' ? (dedOf(b) ? dedLine(dedOf(b)) : '') : b[c])).join(';'))).join('\n'), 'text/csv');
}
/* Les couvertures sont gardées par le service hors ligne (sw.js), pour la librairie sans réseau. */
function warmCovers(force) {
  if (!('serviceWorker' in navigator) || !navigator.serviceWorker.controller || !navigator.onLine) return;
  const urls = [...new Set(S.books.concat(S.albums).map(b => b.couverture).concat(S.books.map(b => (dedOf(b) || {}).p)).filter(c => /^https:\/\//.test(c || '')))];
  const sig = urls.length + ':' + urls.join('').length;
  if (!force && store.get('warmSig', '') === sig && Date.now() - store.get('warmAt', 0) < 3 * 864e5) return;
  navigator.serviceWorker.controller.postMessage({ t: 'covers', urls });
  store.set('warmSig', sig); store.set('warmAt', Date.now());
}
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => {
  if (e.data && e.data.t === 'covers') { S.offline = { done: e.data.done, total: e.data.total }; store.set('offline', S.offline); const el = $('#offc'); if (el) el.textContent = offText(); }
});

/* ================= Lecteur en direct : inventaire et librairie ================= */
/* Le lecteur s'ouvre après la fermeture du panneau (le temps que le bouton retour soit à jour). */
const later = fn => setTimeout(fn, 280);
function swapTo(fn) { if (!sheet.hidden) { closeSheet(); later(fn); } else fn(); }

/* Titre trouvé en ligne -> titre et tome rangés comme dans ta collection. */
function parseTitle(raw) {
  raw = String(raw || '').trim();
  const n = norm(raw); let best = null, bl = 0;
  groupsOf(S.books).forEach(g => { if (!g.first.tome) return; const t = norm(g.first.titre); if (t.length > 2 && t.length > bl && (n === t || n.startsWith(t + ' '))) { best = g; bl = t.length; } });
  if (best) { const m = n.slice(bl).match(/\b(\d{1,3})\b/); return { titre: best.first.titre, tome: m ? m[1] : '', type: best.first.type, auteur: best.first.auteur, serie: best.key }; }
  const m = raw.match(/^(.*?)[\s,.\-–:]*\b(?:tome|t\.?|vol(?:ume)?\.?|n°)\s*(\d{1,3})\b/i);
  if (m && m[1].trim().length > 1) return { titre: m[1].trim(), tome: m[2] };
  return splitTome(raw);
}
const isbnCache = store.get('isbnc', {});
async function lookupCode(code) {
  if (isbnCache[code]) return isbnCache[code];
  const rs = await searchBooks(code);
  let r = rs.find(x => x.isbn === code) || rs[0];
  if (!r && S.cfg) { try { const x = await call('isbn', [code]); if (x && x.titre) r = { titre: x.titre, auteur: x.auteur, couverture: ((x.couvertures || [])[0] || {}).couverture || '' }; } catch (e) {} }
  if (!r) return null;
  const p = parseTitle(r.titre);
  const out = { isbn: code, titre: p.titre, tome: p.tome || '', auteur: p.auteur || r.auteur || '', type: p.type || 'BD', couverture: r.couverture || '', serie: p.serie || '' };
  isbnCache[code] = out;
  const ks = Object.keys(isbnCache); if (ks.length > 300) delete isbnCache[ks[0]];
  store.set('isbnc', isbnCache);
  return out;
}
/* Ce livre est-il déjà chez toi ? Par ISBN, sinon par titre et tome (tes livres importés n'ont pas tous leur ISBN). */
function matchOwned(code, info) {
  return S.books.find(x => x.isbn === code) || (info ? findDup(info.titre, info.tome, '') : null) || null;
}
const pickInfo = i => ({ titre: i.titre, tome: i.tome, auteur: i.auteur, type: i.type || 'BD', couverture: i.couverture || '', isbn: i.isbn || '' });
const miniCov = c => c ? `<img src="${esc(c)}" alt="" referrerpolicy="no-referrer">` : '<i></i>';

/* ---------- Inventaire en rafale ---------- */
let INV = store.get('inv', null);
const saveInv = () => store.set('inv', INV);
function openInventory() {
  if (!INV || !INV.items.length) INV = { lieu: S.lieuDefault, emp: '', items: [] };
  saveInv();
  Isbn.open({ title: 'Inventaire', subtitle: '', onCode: invCode, onAction: invAction, readFile: readBarcode,
    onClose: () => { if (INV && INV.items.length) later(openInvReview); } });
  invPanel();
}
function invPanel() {
  if (!Isbn.isOpen() || !INV) return;
  const n = INV.items.length, last = INV.items.slice(-4).reverse();
  Isbn.title('Inventaire', n ? n + ' livre' + (n > 1 ? 's' : '') + ' scanné' + (n > 1 ? 's' : '') : 'Vise un code-barres, puis le suivant');
  Isbn.panel(`<div class="isbn-strip">${last.length ? last.map(it => `<div class="isbn-it ${it.state}">${miniCov(it.couverture)}<span>${esc(it.state === 'loading' ? 'Recherche…' : it.titre || 'ISBN ' + it.isbn)}${it.tome ? ' · ' + esc(it.tome) : ''}</span><small>${it.state === 'have' ? 'déjà chez toi' : it.state === 'notfound' ? 'titre à taper' : ''}</small></div>`).join('') : '<p class="isbn-empty">Les livres scannés s\'afficheront ici. Pas besoin de toucher l\'écran entre deux livres.</p>'}</div>
    <div class="isbn-row"><button class="isbn-lieu" data-p="ilieu">Rangés à <b>${esc(INV.lieu)}</b></button><button class="scan-big" data-p="idone"${n ? '' : ' disabled'}>${n ? 'Terminer (' + n + ')' : 'Terminer'}</button></div>`);
}
async function invCode(code) {
  if (INV.items.some(i => i.isbn === code)) { Isbn.hint('Déjà scanné, passe au suivant.'); return; }
  const it = { isbn: code, state: 'loading', titre: '', tome: '', auteur: '', couverture: '', type: 'BD' };
  INV.items.push(it); saveInv(); invPanel(); Isbn.hint('');
  const info = await lookupCode(code);
  if (info) Object.assign(it, pickInfo(info), { state: 'ok' }); else it.state = 'notfound';
  const have = matchOwned(code, info);
  if (have) { it.state = 'have'; it.haveId = have.id; }
  saveInv();
  if (Isbn.isOpen()) {
    invPanel();
    if (have) Isbn.hint('« ' + have.titre + (have.tome ? ' ' + have.tome : '') + ' » est déjà dans ta bibliothèque' + (have.statut === 'wishlist' ? ' (dans tes envies).' : have.lieu ? ', à ' + have.lieu + '.' : '.'));
    else if (!info) Isbn.hint('Introuvable en ligne : tu taperas son titre à la fin.');
  } else drawInvReview();
}
function invAction(a) {
  if (a === 'ilieu') { const ls = lieux(); INV.lieu = ls[(ls.indexOf(INV.lieu) + 1) % ls.length]; saveInv(); invPanel(); }
  if (a === 'idone') Isbn.close();
}
function openInvReview() { if (!INV || !INV.items.length) return; openSheet('<div id="invp"></div>'); drawInvReview(); }
function drawInvReview() {
  const p = $('#invp'); if (!p || !INV) return;
  const idx = INV.items.map((it, i) => i), news = idx.filter(i => INV.items[i].state !== 'have'), haves = idx.filter(i => INV.items[i].state === 'have');
  const ready = news.filter(i => INV.items[i].titre && INV.items[i].state !== 'loading').length;
  p.innerHTML = `<h3>Inventaire · ${esc(INV.lieu)}</h3>
    <p class="msg">${news.length} nouveau${news.length > 1 ? 'x' : ''}${haves.length ? ', ' + haves.length + ' déjà chez toi' : ''}. Corrige un titre si besoin, puis ajoute-les.</p>
    ${news.length ? `<label for="inv-emp">Emplacement, pour tous (facultatif)</label><input id="inv-emp" type="text" list="inv-emps" value="${esc(INV.emp || '')}" placeholder="salon, étagère 3" autocomplete="off"><datalist id="inv-emps">${emps(INV.lieu).map(e => `<option value="${esc(e)}">`).join('')}</datalist>` : ''}
    <div class="list">${news.map(i => { const it = INV.items[i]; return `<div class="li inv">${coverHTML({ titre: it.titre || '?', couverture: it.couverture })}<div>
      ${it.state === 'loading' ? '<b>Recherche…</b>' : `<input type="text" data-inv="${i}" data-f="titre" value="${esc(it.titre)}" placeholder="Titre (introuvable en ligne)" aria-label="Titre">
      <div class="pair"><input type="text" data-inv="${i}" data-f="tome" value="${esc(it.tome)}" placeholder="Tome" aria-label="Tome"><input type="text" data-inv="${i}" data-f="auteur" value="${esc(it.auteur)}" placeholder="Auteur" aria-label="Auteur"></div>`}
      <small>ISBN ${esc(it.isbn)}</small></div><button class="round" data-act="idel" data-v="${i}" aria-label="Retirer">${IC.x}</button></div>`; }).join('')}</div>
    ${haves.length ? `<h3 style="margin-top:22px;font-size:17px">Déjà dans ta bibliothèque</h3><div class="list">${haves.map(i => { const it = INV.items[i], b = byId(it.haveId); if (!b) return '';
      const here = b.lieu === INV.lieu && b.statut !== 'wishlist';
      return `<div class="li">${coverHTML(b)}<div><b>${esc(b.titre)}${b.tome ? ' · ' + esc(b.tome) : ''}</b><small>${b.statut === 'wishlist' ? 'Dans tes envies' : 'Noté à ' + esc(b.lieu || '?') + (b.emplacement ? ', ' + esc(b.emplacement) : '')}</small></div>
        ${here ? '<small style="flex:none">bien rangé</small>' : `<button class="btn alt" style="min-height:40px;padding:0 12px;flex:none" data-act="imove" data-v="${i}">${b.statut === 'wishlist' ? 'Je l\'ai' : 'Il est ici'}</button>`}</div>`; }).join('')}</div>` : ''}
    <div class="btns"><button class="btn alt" data-act="iscan">Continuer à scanner</button>${news.length ? `<button class="btn" data-act="iadd"${ready ? '' : ' disabled style="opacity:.4"'}>Ajouter ${ready > 1 ? 'les ' + ready + ' livres' : ready ? 'ce livre' : ''}</button>` : '<button class="btn" data-act="iclear">Terminer</button>'}</div>
    ${news.length ? '<div class="btns" style="margin-top:8px"><button class="btn line" data-act="iclear" style="flex:0 1 auto">Tout effacer</button></div>' : ''}`;
}
function invAdd() {
  const ok = INV.items.filter(it => it.state !== 'have' && it.state !== 'loading' && it.titre);
  const rest = INV.items.filter(it => !ok.includes(it) && it.state !== 'have');
  const learn = INV.items.filter(it => it.state === 'have').map(it => byId(it.haveId)).filter(b => b && !b.isbn);
  const extra = learn.map(b => { const it = INV.items.find(x => x.haveId === b.id); b.isbn = it.isbn; return { a: 'update', args: [b.id, { isbn: it.isbn }] }; });
  const rows = addMany(ok.map(it => Object.assign(pickInfo(it), { statut: 'possede', lieu: INV.lieu, emplacement: INV.emp || '', verifie: 'oui' })), extra);
  const lieu = INV.lieu;
  INV = rest.length ? { lieu, emp: INV.emp, items: rest } : null; saveInv();
  closeSheet();
  toast(rows.length + (rows.length > 1 ? ' livres ajoutés' : ' livre ajouté') + ' à ' + lieu + (rest.length ? ' (' + rest.length + ' sans titre gardé' + (rest.length > 1 ? 's' : '') + ' pour plus tard)' : ''), () => {
    const ids = rows.map(r => r.id); S.books = S.books.filter(b => !ids.includes(b.id));
    enqueue('batch', [ids.map(id => ({ a: 'remove', args: [id] }))]); render();
  });
}

/* ---------- En librairie : est-ce que je l'ai ? ---------- */
let SHOP = null;
function openShop() {
  SHOP = null;
  Isbn.open({ title: 'En librairie', subtitle: 'Est-ce que je l\'ai déjà ?', onCode: shopCode, onAction: shopAction, readFile: readBarcode });
  Isbn.panel('<p class="isbn-empty">Scanne un livre : je te dis si tu l\'as déjà et où, s\'il est dans tes envies, ou quel tome il te manque dans la série.</p>');
}
async function shopCode(code) {
  SHOP = { code, info: null, have: S.books.find(x => x.isbn === code) || null, loading: true, done: '' };
  shopPanel();
  const info = await lookupCode(code);
  if (!SHOP || SHOP.code !== code) return;
  SHOP.info = info; SHOP.loading = false;
  if (!SHOP.have) { SHOP.have = matchOwned(code, info); if (SHOP.have && !SHOP.have.isbn) patch(SHOP.have.id, { isbn: code }); }
  shopPanel();
}
function shopPanel() {
  if (!Isbn.isOpen() || !SHOP) return;
  const { have, info, code, loading, done } = SHOP;
  const shown = have || info || { titre: 'ISBN ' + code };
  const name = esc(shown.titre) + (shown.tome ? ', tome ' + esc(shown.tome) : '');
  let kind, head, detail = '', btns = '';
  if (have && have.statut !== 'wishlist') {
    kind = 'own'; head = 'Tu l\'as déjà';
    detail = 'Rangé à ' + esc(have.lieu || '?') + (have.emplacement ? ', ' + esc(have.emplacement) : '') + (isRead(have) ? ' · lu' : current(have) ? ' · en cours' : ' · pas encore lu');
    btns = `<button class="btn alt" data-p="sopen">Voir la fiche</button>`;
  } else if (have) {
    kind = 'wish'; head = 'Dans tes envies';
    detail = have.ajoute_le ? 'Noté le ' + fmtDate(have.ajoute_le) + '.' : '';
    btns = `<button class="btn" data-p="sbuy">Je l'achète</button>`;
  } else if (loading) {
    kind = 'load'; head = 'Je cherche…';
  } else if (!info) {
    kind = 'none'; head = 'Introuvable en ligne';
    detail = 'Pas dans ta bibliothèque sous cet ISBN. Tu peux l\'ajouter à la main avec le bouton +.';
  } else {
    kind = 'new'; head = 'Tu ne l\'as pas';
    const g = info.serie && groupsOf(owned()).find(x => x.key === info.serie);
    if (g) {
      const nums = ownNums(g), n = tomeNum(info.tome), mx = nums.length ? Math.max(...nums) : 0;
      detail = 'Tu as ' + (nums.length ? (nums.length > 1 ? 'les tomes ' : 'le tome ') + ranges(nums) : g.books.length + ' livre' + (g.books.length > 1 ? 's' : '')) + ' de cette série.';
      if (n != null && n === mx + 1) detail += ' <b>C\'est le suivant.</b>';
      else if (n != null && n < mx) detail += ' <b>Il te manque dans la série.</b>';
      else if (n != null && n > mx + 1) detail += ' Attention, il te manquerait aussi ' + (n - mx - 1 > 1 ? 'les tomes ' + ranges(Array.from({ length: n - mx - 1 }, (_, k) => mx + 1 + k)) : 'le tome ' + (mx + 1)) + '.';
    }
    btns = `<button class="btn alt" data-p="swish">Ajouter aux envies</button><button class="btn" data-p="sbuy">Je l'achète</button>`;
  }
  Isbn.panel(`<div class="verdict ${kind}"><div class="vcov">${coverHTML(Object.assign({}, shown, { couverture: shown.couverture }))}</div><div class="vtxt"><span class="vhead">${head}</span><b>${name}</b>${shown.auteur ? `<small>${esc(shown.auteur)}</small>` : ''}${detail ? `<p>${detail}</p>` : ''}</div></div>
    ${done ? `<p class="vdone">${esc(done)}</p>` : btns ? `<div class="vbtns">${btns}</div>` : ''}`);
}
function shopAction(a) {
  if (!SHOP) return;
  const { have, info } = SHOP;
  if (a === 'sopen' && have) { Isbn.close(); later(() => openFiche(have.id)); return; }
  if (a === 'sbuy') {
    if (have) { buy(have, true); SHOP.done = 'Rangé à ' + S.lieuDefault + '. Bonne lecture !'; }
    else if (info) { addLocal(Object.assign(pickInfo(info), { statut: 'possede', lieu: S.lieuDefault, achat: MOIS[new Date().getMonth()] + ' ' + new Date().getFullYear() })); SHOP.done = 'Ajouté à ta bibliothèque, à ' + S.lieuDefault + '.'; }
  }
  if (a === 'swish' && info) { SHOP.have = addLocal(Object.assign(pickInfo(info), { statut: 'wishlist' })); SHOP.done = 'Ajouté à tes envies.'; }
  shopPanel();
}

/* ---------- Choisir : inventaire ou librairie ---------- */
function openScanMenu() {
  const n = INV && INV.items.length;
  openSheet(`<h3>Scanner des livres</h3><p class="msg">Vise les codes-barres au dos des livres, la caméra les lit toute seule.</p>
    <button class="choice" data-act="sinv"><b>${n ? 'Reprendre l\'inventaire' : 'Inventaire'}</b><span>${n ? n + ' livre' + (n > 1 ? 's' : '') + ' déjà scanné' + (n > 1 ? 's' : '') + ', pas encore ajouté' + (n > 1 ? 's' : '') + '.' : 'Ajoute des livres en rafale, par exemple toute une étagère de Levallois.'}</span>${IC.chev}</button>
    <button class="choice" data-act="sshop"><b>En librairie</b><span>Est-ce que je l'ai déjà ? Est-ce qu'il me manque dans la série ?</span>${IC.chev}</button>
    <button class="choice" data-act="import"><b>Importer une liste</b><span>Pas de code-barres ? Colle une liste de titres, ou un tableau.</span>${IC.chev}</button>`);
}

/* ---------- Lectures passées ---------- */
let pastQ = '', pastOpen = null;
function openPast() { pastQ = ''; pastOpen = null; openSheet('<div id="pastp"></div>'); drawPast(); }
function drawPast() {
  const p = $('#pastp'); if (!p) return;
  const q = norm(pastQ);
  const list = owned().filter(b => !q || norm(b.titre + ' ' + b.auteur + ' ' + b.tome).includes(q))
    .sort((a, b) => (isRead(a) - isRead(b)) || norm(a.titre).localeCompare(norm(b.titre)) || tsort(a.tome).localeCompare(tsort(b.tome))).slice(0, 60);
  p.innerHTML = `<h3>Lectures passées</h3><p class="msg">Touche un livre, indique quand tu l'as fini (le mois suffit, ou seulement l'année), puis passe au suivant.</p>
    <input id="p-q" type="search" placeholder="Filtrer" value="${esc(pastQ)}" style="margin-top:12px" aria-label="Filtrer les livres">
    <div class="list">${list.map(b => {
      const done = reads(b).filter(r => r.e === 'lu' && r.f).map(r => fmtDate(r.f));
      return `<button class="li" data-act="popen" data-id="${esc(b.id)}">${coverHTML(b)}<div><b>${esc(b.titre)}${b.tome ? ' · ' + esc(b.tome) : ''}</b><small>${done.length ? 'Lu ' + done.join(', ') : isRead(b) ? 'Lu, date inconnue' : 'Pas encore noté'}</small></div></button>` +
        (pastOpen === b.id ? `<div style="padding:10px 0 14px;border-bottom:1px solid var(--line)"><div class="pair"><div><label for="p-m">Fini en</label><input id="p-m" type="month" max="${today().slice(0, 7)}"></div><div><label for="p-y">ou seulement l'année</label><input id="p-y" type="number" inputmode="numeric" min="1950" max="${new Date().getFullYear()}" placeholder="${new Date().getFullYear() - 1}"></div></div><div class="btns"><button class="btn" data-act="padd" data-id="${esc(b.id)}">Ajouter cette lecture</button></div></div>` : '');
    }).join('')}</div>`;
}

/* ================= Code-barres sur une photo (le décodeur est dans isbn.js) ================= */
function grayOf(img, crop) {
  const sw = img.naturalWidth * crop, sh = img.naturalHeight * crop, sx = (img.naturalWidth - sw) / 2, sy = (img.naturalHeight - sh) / 2;
  const sc = Math.min(1, 1400 / Math.max(sw, sh)), w = Math.round(sw * sc), h = Math.round(sh * sc);
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data, g = new Uint8ClampedArray(w * h);
  for (let i = 0; i < w * h; i++) g[i] = (d[i * 4] * 299 + d[i * 4 + 1] * 587 + d[i * 4 + 2] * 114) / 1000;
  return [g, w, h];
}
async function readBarcode(file) {
  if ('BarcodeDetector' in window) { try { const bm = await createImageBitmap(file); const r = await new BarcodeDetector({ formats: ['ean_13'] }).detect(bm); if (r[0]) return r[0].rawValue; } catch (e) {} }
  const img = new Image(), url = URL.createObjectURL(file);
  await new Promise((ok, ko) => { img.onload = ok; img.onerror = () => ko(new Error('Image illisible')); img.src = url; });
  URL.revokeObjectURL(url);
  for (const crop of [1, .6, .4]) { const r = Isbn.decode(...grayOf(img, crop)); if (r) return r; }
  return null;
}

/* ================= v4.4 : la vue par les tranches ================= */
/* Chaque livre devient une tranche : sa couleur vient de la couverture, sa hauteur suit le format.
   Une série garde la même tranche d'un tome à l'autre, et les tomes qui te manquent laissent un vide en pointillés. */
const FMT = { BD: [128, 15, 19], Comics: [116, 13, 16], Manga: [92, 17, 21], Livre: [108, 19, 28] };
const h01 = s => ([...String(s)].reduce((a, c) => (a * 33 + c.charCodeAt(0)) >>> 0, 5381) % 1000) / 1000;
const hkey = s => ([...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7)).toString(36) + String(s).length.toString(36);
const SPC = store.get('spc', {});                 // couleur des tranches déjà calculées : { clé de couverture: '#rrggbb' ou '' }
const SPU = new Map();                            // clé -> adresse de la couverture (pour le calcul)
let spcSave = null;
function spineDim(b, key) {
  const f = FMT[b.type] || FMT.BD, big = window.innerWidth >= 700 ? 1.25 : 1;
  const w = f[1] + h01(key) * (f[2] - f[1]), h = f[0] + (h01(key + 'h') - .5) * (b.type === 'Livre' ? 16 : 4);
  return { w: Math.round(w * big), h: Math.round(h * big) };
}
const lumOf = hex => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255); return .2126 * r + .7152 * g + .0722 * b; };
/* Couleur d'une série : celle de la première couverture qui en a une (sinon une couleur fixe tirée du titre). */
function spineColor(g) {
  const withCov = g.books.find(b => okCover(b.couverture));
  const fb = hashColor(g.first.titre);
  if (!withCov) return { c: fb };
  const ck = hkey(withCov.couverture.length > 300 ? withCov.couverture.slice(0, 200) + withCov.couverture.slice(-100) : withCov.couverture);
  SPU.set(ck, withCov.couverture);
  return { c: SPC[ck] || fb, ck: SPC[ck] == null ? ck : '' };
}
function spineHTML(b, dim, col) {
  const short = b.tome && String(b.tome).length <= 4 ? String(b.tome) : '';
  const lt = lumOf(col.c) > .5, mark = b.edition || dedOf(b);
  const label = b.titre + (b.tome ? ', tome ' + b.tome : '') + (b.auteur ? ', ' + b.auteur : '');
  const title = b.type === 'Livre' ? `${esc(b.titre)}${b.auteur ? `<em>${esc(b.auteur.split(',')[0])}</em>` : ''}` : esc(b.titre);
  return `<button class="sp${lt ? ' lt' : ''}${b.type === 'Livre' ? ' nov' : ''}" data-act="open" data-id="${esc(b.id)}"${col.ck ? ` data-ck="${col.ck}"` : ''} style="--c:${col.c};width:${dim.w}px;height:${dim.h}px" aria-label="${esc(label)}" title="${esc(label)}"><span class="st">${title}</span>${short ? `<span class="sn">${esc(short)}</span>` : ''}${current(b) ? '<i class="rib"></i>' : ''}${mark ? '<i class="sed"></i>' : ''}</button>`;
}
function drawSpines(el, list) {
  const t0 = performance.now();
  const all = new Map(groupsOf(owned()).map(g => [g.key, g]));
  const W = el.clientWidth - 40 - 16, GAP = 2;
  let html = '<div class="shelf spines">';
  sections(list).forEach(sec => {
    if (sec.label != null) html += `<div class="shlab"><b>${esc(sec.label)}</b><span>${sec.books.length}</span></div>`;
    const items = [];
    sorted(groupsOf(sec.books)).forEach(g => {
      const col = spineColor(g), dim = spineDim(g.first, g.key);
      // Les tomes qui manquent (6 au plus) : un vide en pointillés à leur place.
      const full = all.get(g.key), miss = full && !/^x\|/.test(g.key) ? seriesMiss(full) : [];
      const gh = miss.length && miss.length <= 6 ? miss.map(n => ({ n, t: n })) : [];
      const bs = g.books.map(b => ({ b, t: tomeNum(b.tome) }));
      const seq = bs.concat(gh).sort((a, b) => (a.t == null ? 1e4 : a.t) - (b.t == null ? 1e4 : b.t));
      seq.forEach(x => items.push({ w: dim.w, html: x.b ? spineHTML(x.b, dim, col)
        : `<button class="sp gh" data-act="series" data-key="${esc(g.key)}" style="width:${dim.w}px;height:${dim.h}px" aria-label="${esc(g.first.titre)}, tome ${x.n} manquant" title="Tome ${x.n} manquant"><span class="sn">${x.n}</span></button>` }));
    });
    let row = '', used = 0;
    items.forEach(it => {
      if (used && used + it.w > W) { html += `<div class="srow">${row}</div><div class="plank"></div>`; row = ''; used = 0; }
      row += it.html; used += it.w + GAP;
    });
    if (row) html += `<div class="srow">${row}</div><div class="plank"></div>`;
  });
  el.innerHTML = html + '</div>';
  watchSpines(el);
  if (window.__bib) window.__bib.spineMs = Math.round(performance.now() - t0);
}
/* Couleurs : calculées seulement pour les étagères qu'on voit, 3 à la fois, puis gardées sur le téléphone. */
let spIO = null; const spQ = [], spBusy = new Set(); let spRun = 0;
function watchSpines(el) {
  if (spIO) spIO.disconnect();
  if (!('IntersectionObserver' in window)) return;
  spIO = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return; spIO.unobserve(e.target);
    e.target.querySelectorAll('[data-ck]').forEach(x => { const k = x.dataset.ck; if (SPC[k] == null && !spBusy.has(k)) { spBusy.add(k); spQ.push(k); } });
    spPump();
  }), { rootMargin: '600px 0px' });
  el.querySelectorAll('.srow').forEach(r => spIO.observe(r));
}
function spPump() {
  while (spRun < 3 && spQ.length) {
    const k = spQ.shift(); spRun++;
    domColor(SPU.get(k)).then(c => {
      SPC[k] = c || ''; spRun--; spBusy.delete(k);
      if (c) document.querySelectorAll(`[data-ck="${k}"]`).forEach(x => { x.style.setProperty('--c', c); x.classList.toggle('lt', lumOf(c) > .5); x.removeAttribute('data-ck'); });
      clearTimeout(spcSave); spcSave = setTimeout(() => store.set('spc', SPC), 800);
      spPump();
    });
  }
}
/* Couleur dominante (et non une moyenne boueuse) : on regroupe les pixels par teinte et on garde le groupe le plus présent,
   en favorisant les couleurs franches et le bord gauche, côté tranche. */
function domColor(url) {
  return new Promise(res => {
    if (!url) return res(null);
    const img = new Image(); img.crossOrigin = 'anonymous'; img.referrerPolicy = 'no-referrer'; img.decoding = 'async';
    const to = setTimeout(() => res(null), 9000);
    img.onload = () => {
      clearTimeout(to);
      try {
        const W = 20, H = 30, c = document.createElement('canvas'); c.width = W; c.height = H;
        const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, W, H);
        const d = x.getImageData(0, 0, W, H).data, bins = new Map();
        for (let i = 0, p = 0; i < d.length; i += 4, p++) {
          const r = d[i], g = d[i + 1], b = d[i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b);
          const w = (.35 + 1.6 * (mx - mn) / 255) * (p % W < 5 ? 1.6 : 1);
          const k = (r >> 5) << 6 | (g >> 5) << 3 | (b >> 5), o = bins.get(k) || [0, 0, 0, 0];
          o[0] += w; o[1] += r * w; o[2] += g * w; o[3] += b * w; bins.set(k, o);
        }
        let best = null; bins.forEach(o => { if (!best || o[0] > best[0]) best = o; });
        res('#' + [1, 2, 3].map(j => pad(Math.round(best[j] / best[0]).toString(16))).join(''));
      } catch (e) { res(null); }
    };
    img.onerror = () => { clearTimeout(to); res(null); };
    img.src = url;
  });
}
function setView(v) {
  if (S.view === v) return;
  S.view = v; store.set('view', v);
  const go = () => { const l = $('#libx') && libList(); document.querySelectorAll('.vsw button').forEach(x => { x.classList.toggle('on', x.dataset.v === v); x.setAttribute('aria-pressed', x.dataset.v === v); }); drawShelf(l, false); };
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(go); else go();
}

/* ================= v4.4 : la vitrine ================= */
/* Tes pièces : éditions particulières (tirage de tête, signé, collector…) et livres dédicacés. */
const EDRANK = { 'Tirage de tête': 0, 'Signé': 1, 'Collector': 2, 'Édition spéciale': 3 };
const vRank = b => b.edition && EDRANK[b.edition] != null ? EDRANK[b.edition] : dedOf(b) ? 1 : 4;
function vitrine() {
  return owned().filter(b => b.edition || dedOf(b)).sort((a, b) => vRank(a) - vRank(b) || norm(a.titre).localeCompare(norm(b.titre)) || tsort(a.tome).localeCompare(tsort(b.tome)));
}
const vKind = (b, k) => k === 'all' || (k === 'ded' ? !!dedOf(b) : b.edition === k);
function drawVitrine(el) {
  const all = vitrine();
  if (!all.length) {
    el.innerHTML = `<section class="vit"><div class="vit-h"><span class="vit-k">La vitrine</span><b>Encore vide</b></div>
      <p class="vit-e">Tes collectors, tirages de tête et albums dédicacés viendront ici tout seuls. Dans la fiche d'un livre, choisis son <b>édition</b>, ou ajoute la <b>photo de sa dédicace</b>.</p></section>`;
    return;
  }
  const nDed = all.filter(dedOf).length, eds = {};
  all.forEach(b => { if (b.edition) eds[b.edition] = (eds[b.edition] || 0) + 1; });
  const kinds = [['all', 'Tout', all.length]].concat(nDed ? [['ded', 'Dédicaces', nDed]] : [], Object.keys(eds).sort((a, b) => (EDRANK[a] ?? 9) - (EDRANK[b] ?? 9)).map(e => [e, e === 'Signé' ? 'Signés' : e === 'Collector' ? 'Collectors' : e === 'Tirage de tête' ? 'Tirages de tête' : e, eds[e]]));
  if (!kinds.some(k => k[0] === S.vitK)) S.vitK = 'all';
  const list = all.filter(b => vKind(b, S.vitK));
  const sum = [nDed ? nDed + ' dédicace' + (nDed > 1 ? 's' : '') : '', ...Object.keys(eds).map(e => eds[e] + ' ' + (eds[e] > 1 ? kinds.find(k => k[0] === e)[1].toLowerCase() : e.toLowerCase()))].filter(Boolean).join(' · ');
  el.innerHTML = `<section class="vit"><div class="vit-h"><span class="vit-k">La vitrine</span><b>${all.length} pièce${all.length > 1 ? 's' : ''}</b>${kinds.length > 2 ? '' : `<span class="vit-s">${esc(sum)}</span>`}</div>
    ${kinds.length > 2 ? `<div class="vit-f">${kinds.map(k => `<button data-act="vitk" data-v="${esc(k[0])}" class="${S.vitK === k[0] ? 'on' : ''}">${esc(k[1])}<span>${k[2]}</span></button>`).join('')}</div>` : ''}
    <div class="vit-tr" id="vtr">${list.map(pieceHTML).join('')}</div>
    <div class="vit-ix" id="vix" aria-hidden="true">${list.length > 12 ? `<small>1 / ${list.length}</small>` : list.length > 1 ? list.map((b, i) => `<i${i ? '' : ' class="on"'}></i>`).join('') : ''}</div></section>`;
  const tr = $('#vtr'); let raf = 0;
  const focus = () => {
    raf = 0; const items = tr.children; if (!items.length) return;
    const mid = tr.scrollLeft + tr.clientWidth / 2; let bi = 0, bd = 1e9;
    for (let i = 0; i < items.length; i++) { const it = items[i], dd = Math.abs(it.offsetLeft + it.offsetWidth / 2 - mid); if (dd < bd) { bd = dd; bi = i; } }
    for (let i = 0; i < items.length; i++) items[i].classList.toggle('on', i === bi);
    document.querySelectorAll('#vix i').forEach((x, i) => x.classList.toggle('on', i === bi));
    const sm = $('#vix small'); if (sm) sm.textContent = (bi + 1) + ' / ' + items.length;
  };
  tr.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(focus); }, { passive: true });
  focus();
}
function pieceHTML(b) {
  const d = dedOf(b);
  const plq = [b.edition, d ? (b.edition ? 'dédicacé' : 'Dédicacé') : ''].filter(Boolean).join(' · ');
  return `<figure class="vp"><div class="vp-st"><span class="vp-l" aria-hidden="true"></span>${bookHTML(b, { noRibbon: true })}${d && d.p ? `<button class="vp-d" data-act="dphoto" data-id="${esc(b.id)}" aria-label="Voir la dédicace"><img src="${esc(d.p)}" alt="" loading="lazy" referrerpolicy="no-referrer"></button>` : ''}</div>
    <figcaption><span class="plq">${esc(plq)}</span><b>${esc(b.titre)}${b.tome ? ' · ' + esc(b.tome) : ''}</b><em>${esc(d ? dedLine(d) : b.auteur)}</em></figcaption></figure>`;
}

/* ================= v4.4 : la dédicace ================= */
/* Rangée dans la colonne « note » du Sheet (déjà là depuis la v3) : pas besoin de recoller le script.
   Si cette colonne contenait une note de l'ancienne appli, elle est gardée telle quelle. */
function noteObj(b) {
  const s = String(b.note || '');
  if (s.charAt(0) === '{') { try { const o = JSON.parse(s); if (o && o.v === 1) return o; } catch (e) {} }
  return { v: 1, t: s };
}
const dedOf = b => { const d = noteObj(b).ded; return d && (d.p || d.par || d.ou || d.q) ? d : null; };
function setDed(b, d, msg) {
  const o = noteObj(b); if (d) o.ded = d; else delete o.ded;
  patch(b.id, { note: o.ded ? JSON.stringify(o) : (o.t || '') }, msg);
}
const monthText = q => { const p = String(q || '').split('-'); return p.length > 1 ? MOIS[+p[1] - 1] + ' ' + p[0] : p[0] || ''; };
const dedLine = d => [d.par ? 'Dédicacé par ' + d.par : 'Dédicacé', [d.ou, monthText(d.q)].filter(Boolean).join(', ')].filter(Boolean).join(' · ');
function dedPlaces() { const c = {}; owned().forEach(b => { const d = dedOf(b); if (d && d.ou) c[d.ou] = (c[d.ou] || 0) + 1; }); return Object.keys(c).sort((a, b) => c[b] - c[a]); }
let DED = null;
function openDed(b) {
  const d = dedOf(b) || {};
  DED = { id: b.id, p: d.p || '', par: d.par != null ? d.par : (b.auteur || '').split(',')[0].trim(), ou: d.ou || '', q: d.q || today().slice(0, 7), canvas: null, had: !!dedOf(b), busy: false };
  openSheet('<div id="dedp"></div>'); drawDed();
}
function keepDed() { if (!$('#d-par')) return; DED.par = $('#d-par').value.trim(); DED.ou = $('#d-ou').value.trim(); DED.q = $('#d-q').value; }
function drawDed() {
  const p = $('#dedp'), b = DED && byId(DED.id); if (!p || !b) return;
  p.innerHTML = `<h3>${DED.had ? 'La dédicace' : 'Ajouter une dédicace'}</h3><p class="msg">${esc(b.titre)}${b.tome ? ', tome ' + esc(b.tome) : ''}</p>
    <div class="dedph${DED.p ? ' has' : ''}">${DED.p ? `<img src="${esc(DED.p)}" alt="Photo de la dédicace" referrerpolicy="no-referrer">` : `<div class="dedph-e">${IC.camera}<span>La page dédicacée, prise bien à plat</span></div>`}
      <label class="btn ${DED.p ? 'alt' : ''} file">${DED.busy ? 'Préparation…' : DED.p ? 'Changer la photo' : 'Prendre ou choisir une photo'}<input type="file" accept="image/*" id="d-file"></label></div>
    <label for="d-par">Dédicacé par</label><input id="d-par" type="text" value="${esc(DED.par)}" placeholder="l'auteur, le dessinateur…" autocomplete="off">
    <div class="pair"><div><label for="d-ou">Où</label><input id="d-ou" type="text" list="d-ous" value="${esc(DED.ou)}" placeholder="Angoulême, une librairie…" autocomplete="off"><datalist id="d-ous">${dedPlaces().map(x => `<option value="${esc(x)}">`).join('')}</datalist></div>
      <div><label for="d-q">Quand</label><input id="d-q" type="month" value="${esc(DED.q)}"></div></div>
    <div class="btns">${DED.had ? '<button class="btn danger" data-act="ddel">Retirer</button>' : '<button class="btn alt" data-act="sclose">Annuler</button>'}<button class="btn" data-act="dsave"${DED.busy ? ' disabled' : ''}>Enregistrer</button></div>`;
}
/* Photo : tout de suite une version légère dans le Sheet, puis la version nette dans ton Drive (même dossier que les couvertures). */
async function fileCanvas(file, long) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const k = Math.min(1, long / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, c.width, c.height); return c;
  } finally { URL.revokeObjectURL(url); }
}
function lightPhoto(c) {
  let w = 560, q = .74, out = '';
  for (let i = 0; i < 10; i++) { out = sizedCanvas(c, w).toDataURL('image/jpeg', q); if (out.length < 34000) break; w = Math.round(w * .87); q = Math.max(.45, q - .05); }
  return out;
}
async function dedFile(file) {
  keepDed(); DED.busy = true; drawDed();
  try { DED.canvas = await fileCanvas(file, 1800); DED.p = lightPhoto(DED.canvas); }
  catch (e) { toast('Cette image ne s\'ouvre pas. Essaie une photo JPEG.'); }
  DED.busy = false; drawDed();
}
async function saveDed() {
  keepDed();
  const b = byId(DED.id); if (!b) return closeSheet();
  const d = { p: DED.p, par: DED.par, ou: DED.ou, q: DED.q }, canvas = DED.canvas, light = DED.p;
  closeSheet(); setDed(b, d, DED.had ? 'Dédicace modifiée' : 'Dédicace ajoutée : le livre entre dans ta vitrine');
  ficheBack = !!d.p; const fl = $('.fiche .flip'); if (fl) fl.classList.toggle('back', ficheBack);
  if (!canvas) return;
  try {
    const big = canvas.toDataURL('image/jpeg', .86);
    const r = await call('upload', [big.split(',')[1], ('Dédicace ' + b.titre + (b.tome ? ' ' + b.tome : '')).slice(0, 80)]);
    const url = r && r.id ? await driveUrl(r.id) : '';
    const x = byId(b.id), cur = x && dedOf(x);
    if (url && cur && cur.p === light) setDed(x, Object.assign({}, cur, { p: url }));
  } catch (e) { /* hors ligne ou Drive pas autorisé : la version légère reste, c'est suffisant */ }
}
function openPhoto(src, cap) {
  const d = document.createElement('div'); d.className = 'lb'; d.setAttribute('role', 'dialog');
  d.innerHTML = `<img src="${esc(src)}" alt="Dédicace" referrerpolicy="no-referrer">${cap ? `<p>${esc(cap)}</p>` : ''}<span>Touche pour fermer</span>`;
  d.addEventListener('click', () => { d.classList.add('out'); setTimeout(() => d.remove(), 200); });
  document.body.appendChild(d);
}

/* ================= Toast ================= */
/* ================= v4.5 : étiquettes, records, achats ================= */
/* Étiquettes libres, plusieurs par livre, rangées dans la colonne « etiquettes » du Sheet (« Label 619, Jeunesse »). */
const tagsOf = b => { const seen = new Set(); return String((b && b.etiquettes) || '').split(/[,;]/).map(s => s.trim()).filter(s => s && !seen.has(norm(s)) && seen.add(norm(s))); };
const hasTag = (b, t) => tagsOf(b).some(x => norm(x) === norm(t));
const srvNum = () => parseFloat(S.srv) || 0;
const tagsOnServer = () => srvNum() >= 4.5;
const scriptBehind = () => S.online && !S.guest && !!S.srv && srvNum() < 4.6;
/* Toutes les étiquettes, avec leur nombre de livres (dans la liste donnée), les plus utilisées d'abord. */
function allTags(list) {
  const m = new Map();
  S.books.forEach(b => tagsOf(b).forEach(t => { if (!m.has(norm(t))) m.set(norm(t), { t, n: 0 }); }));
  S.tagX.forEach(t => { if (!m.has(norm(t))) m.set(norm(t), { t, n: 0 }); });
  (list || owned()).forEach(b => tagsOf(b).forEach(t => m.get(norm(t)).n++));
  return [...m.values()].sort((a, b) => b.n - a.n || a.t.localeCompare(b.t, 'fr'));
}
const passFilters = b => (!S.ftype || (b.type || 'BD') === S.ftype) && S.ftags.every(t => hasTag(b, t));
const filtersOn = () => !!S.ftype || S.ftags.length > 0;
function saveFilters() { store.set('ftype', S.ftype); store.set('ftags', S.ftags); }
/* Change les étiquettes de plusieurs livres d'un coup : un seul envoi au Sheet. */
function setTagsMany(changes, msg) {
  changes = changes.filter(c => c.b);
  if (!changes.length) return;
  const before = changes.map(c => ({ id: c.b.id, v: c.b.etiquettes || '' }));
  const ops = changes.map(c => {
    const v = c.tags.join(', '); c.b.etiquettes = v;
    const send = notePending(c.b.id, { etiquettes: v });
    return send.etiquettes != null ? { a: 'update', args: [c.b.id, send] } : null;
  }).filter(Boolean);
  if (ops.length) enqueue('batch', [ops]); else save();
  render(); refreshFiche();
  if (msg) toast(msg, () => setTagsMany(before.map(x => ({ b: byId(x.id), tags: tagsOf({ etiquettes: x.v }) }))));
}
/* v4.6 : un champ que le script ne connaît pas encore reste sur le téléphone, puis part dès que le script est à jour. */
const FIELD_MIN = { etiquettes: 4.5, pile: 4.6, etoiles: 4.6, annee: 4.6, genre: 4.6, format: 4.6, ecoutes: 4.6, morceaux: 4.6 };
function setPref(k, v) {
  S.prefs[k] = v; S.prefsDirty = true; store.set('prefs', S.prefs); store.set('prefsDirty', true);
  enqueue('prefs', [{ [k]: v }]);
}
function saveTagX() { store.set('tagX', S.tagX); setPref('tagX', S.tagX); }
/* Renvoie ce qui peut partir tout de suite au script ; le reste attend sur le téléphone. */
function notePending(id, f) {
  const send = {}; let n = 0;
  Object.keys(f).forEach(k => {
    const late = FIELD_MIN[k] && srvNum() < FIELD_MIN[k];
    if (late && !(k === 'etoiles' && /^\d?$/.test(f[k]))) { (S.pend[id] = S.pend[id] || {})[k] = f[k]; n++; }
    else { send[k] = f[k]; if (S.pend[id]) delete S.pend[id][k]; }
  });
  if (n || S.pend[id]) { if (S.pend[id] && !Object.keys(S.pend[id]).length) delete S.pend[id]; store.set('pend', S.pend); }
  return send;
}
function mergePending(v) {
  const ids = Object.keys(S.pend); if (!ids.length) return;
  const sv = parseFloat(v) || 0;
  ids.forEach(id => {
    const b = byId(id), f = S.pend[id];
    if (!b) { delete S.pend[id]; return; }
    const ready = {};
    Object.keys(f).forEach(k => {
      if (sv >= (FIELD_MIN[k] || 0)) { if ((b[k] || '') !== f[k]) ready[k] = f[k]; b[k] = f[k]; delete f[k]; }
      else b[k] = f[k];                               // script encore ancien : on garde la valeur du téléphone
    });
    if (Object.keys(ready).length) S.queue.push({ a: 'update', args: [id, ready] });
    if (!Object.keys(f).length) delete S.pend[id];
  });
  store.set('pend', S.pend);
}

/* Puces de filtre sous les lieux : type (BD, Manga…) et étiquettes, combinables avec le lieu. */
function chipsHTML() {
  const base = owned().filter(b => S.lieu === 'Tous' || b.lieu === S.lieu);
  const types = TYPES.filter(t => base.some(b => (b.type || 'BD') === t));
  const tags = allTags(base).filter(x => x.n || S.ftags.some(t => norm(t) === norm(x.t)) || S.tagX.some(t => norm(t) === norm(x.t)));
  const chip = (act, v, label, n, on) => `<button class="chip${on ? ' on' : ''}" data-act="${act}" data-v="${esc(v)}" aria-pressed="${on}">${esc(label)}${n != null ? `<span>${n}</span>` : ''}</button>`;
  const on = x => S.ftags.some(t => norm(t) === norm(x.t));
  tags.sort((a, b) => on(b) - on(a));
  const typeHTML = types.length > 1 ? types.map(t => chip('ftype', t, t, base.filter(b => (b.type || 'BD') === t).length, S.ftype === t)).join('') : '';
  return `<div class="chips" role="group" aria-label="Filtres">` +
    (filtersOn() ? `<button class="chip clr" data-act="fclear" aria-label="Enlever les filtres">${IC.x}</button>` : '') +
    (S.ftype && typeHTML ? typeHTML + '<i class="csep"></i>' : '') +
    tags.map(x => chip('ftag', x.t, x.t, x.n, S.ftags.some(t => norm(t) === norm(x.t)))).join('') +
    `<button class="chip add" data-act="tags">${tags.length ? '+ Étiquette' : '+ Créer un filtre'}</button>` +
    (!S.ftype && typeHTML ? (tags.length || !S.guest ? '<i class="csep"></i>' : '') + typeHTML : '') + '</div>';
}
function toggleTagFilter(t) {
  const i = S.ftags.findIndex(x => norm(x) === norm(t));
  if (i < 0) S.ftags.push(t); else S.ftags.splice(i, 1);
  saveFilters(); render();
}

/* Suggestions : ce que l'appli reconnaît toute seule. Rien n'est posé sans ton accord. */
const tIn = (b, list) => list.some(t => norm(b.titre) === norm(t));
const JEUNESSE_IDS = new Set(['lve460f3', 'lv69679e', 'lvf32b11', 'lvfc97a1', 'lv0a82f1', 'lv4bced3', 'lv6376cd', 'lv39ce29', 'lv4d0481', 'lv3da628', 'lv9068a9', 'lv629c39', 'lv33da4d', 'lv9699d5', 'lvbd9d99', 'lvb8d8ca', 'lve64459']);
const CLASSIC = new Set(['homere', 'platon', 'plaute', 'apulee', 'virgile', 'ovide', 'sophocle', 'euripide', 'moliere', 'racine', 'corneille', 'montesquieu', 'voltaire', 'rousseau', 'diderot', 'marivaux', 'beaumarchais',
  'hugo', 'balzac', 'flaubert', 'zola', 'maupassant', 'stendhal', 'dumas', 'musset', 'baudelaire', 'rimbaud', 'verlaine', 'apollinaire', 'rostand', 'verne', 'sue', 'proust', 'gide', 'camus', 'sartre', 'vercors', 'ionesco', 'beckett', 'anouilh', 'giono', 'pagnol', 'colette', 'duras', 'yourcenar', 'kessel', 'druon', 'exupery', 'cocteau', 'lagarce',
  'swift', 'shakespeare', 'dickens', 'austen', 'bronte', 'wilde', 'orwell', 'huxley', 'london', 'hemingway', 'steinbeck', 'fitzgerald', 'poe', 'melville', 'kafka', 'zweig', 'hesse', 'rilke', 'remarque', 'goethe', 'uhlman', 'cervantes',
  'dostoievski', 'tolstoi', 'tchekhov', 'gogol', 'pouchkine', 'boulgakov', 'zamiatine']);
const MANGAKA = new Set(['urasawa', 'miura', 'taniguchi', 'yukimura', 'toriyama', 'oda', 'kishimoto', 'tezuka', 'inoue', 'arakawa', 'isayama', 'murata', 'boichi', 'kubo', 'togashi', 'fujimoto', 'gotouge', 'horikoshi', 'otomo', 'takahashi', 'tsugumi', 'ohba', 'obata', 'adachi', 'kamimura', 'mizuki', 'ito', 'asano', 'nihei', 'tsutsui']);
const SEEDS = [
  { tag: 'Collection Signé', why: 'La collection Signé du Lombard', test: b => tIn(b, ['Sœurs des vagues', 'La Vallée des oubliées', 'Au cœur du désert', 'Texas Jack', 'Sykes', 'Zaroff']) || /sign[ée]\s*\(?\s*(le\s*)?lombard|collection sign/i.test((b.note || '') + ' ' + (b.edition || '')) },
  { tag: 'Label 619', why: 'Bablet, Hoka Hey!, Midnight…', test: b => /619/.test((b.auteur || '') + ' ' + (b.edition || '') + ' ' + (b.note || '')) || tIn(b, ['The Midnight Order', 'Midnight Tales', 'Asphalte sauvage', 'Hoka Hey!', 'La Belle Mort', 'Adrastée', 'Shangri-La', 'Carbone & Silicium', 'Silent Jenny']) },
  { tag: 'Jeunesse', why: 'Tes livres d\'enfance de Levallois', test: b => JEUNESSE_IDS.has(b.id) || /larousse junior|jeunesse/i.test((b.note || '') + ' ' + (b.edition || '')) },
  { tag: 'Classiques', why: 'Hugo, Camus, Orwell, Zweig…', test: b => (b.type || 'BD') === 'Livre' && CLASSIC.has(lastName(b.auteur)) }
];
const seedMatches = s => S.books.filter(b => s.test(b) && !hasTag(b, s.tag));
const mangaMatches = () => S.books.filter(b => (b.type || 'BD') === 'BD' && MANGAKA.has(lastName(b.auteur)));
function suggestions() {
  const out = SEEDS.map((s, i) => ({ i, s, list: seedMatches(s) })).filter(x => x.list.length && !S.tagSeen.includes(norm(x.s.tag)));
  const mg = S.tagSeen.includes('#manga') ? [] : mangaMatches();
  return { tags: out, manga: mg };
}

let TG = null;
function openTags() { TG = { mode: 'list' }; openSheet('<div id="tgp"></div>'); drawTags(); }
const stackMini = list => `<span class="stackmini">${list.slice(0, 3).map(b => coverHTML(b)).join('')}</span>`;
function drawTags() {
  const p = $('#tgp'); if (!p || !TG) return;
  if (TG.mode !== 'list') return drawPick();
  const tags = allTags(S.books), sug = suggestions();
  p.innerHTML = `<h3>Étiquettes</h3><p class="msg">Crée tes propres collections : elles deviennent des filtres dans la Bibliothèque, à combiner avec le lieu et le type. Un livre peut en avoir plusieurs.</p>` +
    (scriptBehind() ? `<p class="msg" style="color:var(--warm)">Ton script Google n'est pas encore à jour : tes changements restent sur ce téléphone en attendant (voir Réglages).</p>` : '') +
    (sug.tags.length || sug.manga.length ? `<label>Repérés pour toi</label><div class="list">` +
      sug.tags.map(x => `<button class="li" data-act="tgsug" data-v="${x.i}">${stackMini(x.list)}<div style="margin-left:12px"><b>${esc(x.s.tag)}</b><small>${x.list.length} livre${x.list.length > 1 ? 's' : ''} · ${esc(x.s.why)}</small></div>${IC.chev}</button>`).join('') +
      (sug.manga.length ? `<button class="li" data-act="tgmanga">${stackMini(sug.manga)}<div style="margin-left:12px"><b>Mangas rangés en BD</b><small>${sug.manga.length} livre${sug.manga.length > 1 ? 's' : ''} · à passer en type Manga ?</small></div>${IC.chev}</button>` : '') +
      `</div>` : '') +
    `<label>Tes étiquettes</label>` +
    (tags.length ? `<div class="list">${tags.map(x => `<button class="li" data-act="tgedit" data-v="${esc(x.t)}"><span class="tgdot">${esc(x.t.slice(0, 1).toUpperCase())}</span><div><b>${esc(x.t)}</b><small>${x.n ? x.n + ' livre' + (x.n > 1 ? 's' : '') : 'vide : touche pour la remplir'}</small></div>${IC.chev}</button>`).join('')}</div>`
      : `<p class="msg" style="margin-top:0">Aucune pour l'instant. Idées : Jeunesse, Classiques, Label 619, À prêter, Coups de cœur…</p>`) +
    `<form id="tgform" class="tgnew"><input id="tg-new" type="text" maxlength="40" placeholder="Nouvelle étiquette" autocomplete="off" aria-label="Nom de la nouvelle étiquette"><button class="btn" type="submit">Créer</button></form>`;
}
/* Choisir les livres d'une étiquette (ou à passer en Manga) : une ligne par série, recherche en haut. */
function openPick(o) {
  TG = Object.assign({ mode: 'pick', q: '', orig: null }, o);
  if (!TG.sel) TG.sel = new Set(TG.kind === 'manga' ? [] : S.books.filter(b => hasTag(b, TG.orig || TG.name)).map(b => b.id));
  if (sheet.hidden) openSheet('<div id="tgp"></div>');
  drawPick();
}
function pickRows() {
  const q = norm(TG.q);
  const pool = TG.kind === 'manga' ? TG.pool.map(byId).filter(Boolean) : S.books;
  const gs = groupsOf(pool).filter(g => !q || norm([g.first.titre, g.first.auteur, g.books.map(b => b.tome).join(' '), g.first.lieu].join(' ')).includes(q));
  const st = g => { const n = g.books.filter(b => TG.sel.has(b.id)).length; return n === 0 ? 0 : n === g.books.length ? 2 : 1; };
  gs.sort((a, b) => (TG.first.has(b.key) - TG.first.has(a.key)) || norm(a.first.titre).localeCompare(norm(b.first.titre), 'fr'));
  return gs.slice(0, q ? 200 : 400).map(g => {
    const s = st(g), n = g.books.length, w = g.books.every(b => b.statut === 'wishlist');
    return `<button class="li pk${s ? ' on' : ''}" data-act="tgtog" data-key="${esc(g.key)}" aria-pressed="${s === 2}">${coverHTML(g.books.find(current) || g.first)}<div><b>${esc(g.first.titre)}</b><small>${esc([n > 1 ? n + ' tomes' + (s === 1 ? ' (' + g.books.filter(b => TG.sel.has(b.id)).length + ' cochés)' : '') : g.first.tome ? 'Tome ' + g.first.tome : '', g.first.auteur, w ? 'envie' : g.first.lieu].filter(Boolean).join(' · '))}</small></div><span class="ck${s === 1 ? ' half' : ''}"></span></button>`;
  }).join('') || `<p class="msg">Rien trouvé.</p>`;
}
function drawPick() {
  const p = $('#tgp'); if (!p) return;
  if (!TG.first) TG.first = new Set(groupsOf(S.books.filter(b => TG.sel.has(b.id))).map(g => g.key));
  const n = TG.sel.size, manga = TG.kind === 'manga';
  p.innerHTML = `<div class="tgtop"><button class="back dark" data-act="tgback"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>Étiquettes</button></div>` +
    (manga ? `<h3>Passer en Manga</h3><p class="msg">Ces livres sont rangés en BD, mais leur auteur est un mangaka. Coche ceux à ranger dans Manga.</p>`
      : `<label for="tg-name" style="margin-top:4px">Nom de l'étiquette</label><input id="tg-name" type="text" maxlength="40" value="${esc(TG.name)}" autocomplete="off">
         ${TG.why ? `<p class="msg">Repérés par l'appli (${esc(TG.why)}) : décoche ce qui ne va pas, ou ajoute ce qui manque.</p>` : `<p class="msg">Coche les livres. Une série se coche d'un coup.</p>`}`) +
    `<label class="search" style="margin-top:12px"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input id="tg-q" type="search" placeholder="Chercher un titre, un auteur" value="${esc(TG.q)}" autocomplete="off" aria-label="Chercher"></label>` +
    `<div class="list" id="tglist">${pickRows()}</div>` +
    `<div class="tgbar"><button class="btn" data-act="tgsave" id="tgsave">${manga ? 'Passer ' + n + ' livre' + (n > 1 ? 's' : '') + ' en Manga' : 'Enregistrer · ' + n + ' livre' + (n > 1 ? 's' : '')}</button>${TG.orig ? '<button class="btn danger" data-act="tgdel">Supprimer</button>' : ''}</div>`;
}
function pickToggle(key) {
  const pool = TG.kind === 'manga' ? TG.pool.map(byId).filter(Boolean) : S.books;
  const g = groupsOf(pool).find(x => x.key === key); if (!g) return;
  const all = g.books.every(b => TG.sel.has(b.id));
  g.books.forEach(b => all ? TG.sel.delete(b.id) : TG.sel.add(b.id));
  const l = $('#tglist'), top = l ? $('#sheet .panel').scrollTop : 0;
  l.innerHTML = pickRows(); $('#sheet .panel').scrollTop = top;
  const n = TG.sel.size; $('#tgsave').textContent = TG.kind === 'manga' ? 'Passer ' + n + ' livre' + (n > 1 ? 's' : '') + ' en Manga' : 'Enregistrer · ' + n + ' livre' + (n > 1 ? 's' : '');
}
function pickSave() {
  if (TG.kind === 'manga') {
    const ids = [...TG.sel], before = ids.map(id => ({ id, type: (byId(id) || {}).type }));
    markSeen('#manga'); closeSheet();
    if (!ids.length) return;
    const ops = ids.map(id => { const b = byId(id); b.type = 'Manga'; return { a: 'update', args: [id, { type: 'Manga' }] }; });
    enqueue('batch', [ops]); render();
    toast(ids.length + ' livre' + (ids.length > 1 ? 's passés' : ' passé') + ' en Manga', () => { enqueue('batch', [before.map(x => { const b = byId(x.id); if (b) b.type = x.type; return { a: 'update', args: [x.id, { type: x.type }] }; })]); render(); });
    return;
  }
  const name = ($('#tg-name').value || '').trim().replace(/[,;]/g, ' ').replace(/\s+/g, ' ');
  if (!name) { toast('Donne un nom à l\'étiquette.'); return; }
  const old = TG.orig || TG.name, changes = [];
  S.books.forEach(b => {
    const cur = tagsOf(b), want = TG.sel.has(b.id);
    let next = cur.filter(t => norm(t) !== norm(old) && norm(t) !== norm(name));
    if (want) next.push(name);
    if (next.join(', ') !== cur.join(', ')) changes.push({ b, tags: next });
  });
  if (TG.seed != null) markSeen(norm(SEEDS[TG.seed].tag));
  S.tagX = S.tagX.filter(t => norm(t) !== norm(old) && norm(t) !== norm(name));
  if (!TG.sel.size) S.tagX.push(name);
  saveTagX();
  const fi = S.ftags.findIndex(t => norm(t) === norm(old)); if (fi >= 0) { S.ftags[fi] = name; saveFilters(); }
  closeSheet();
  if (changes.length) setTagsMany(changes, '« ' + name + ' » : ' + TG.sel.size + ' livre' + (TG.sel.size > 1 ? 's' : ''));
  else render();
}
function pickDelete() {
  const old = TG.orig, changes = S.books.filter(b => hasTag(b, old)).map(b => ({ b, tags: tagsOf(b).filter(t => norm(t) !== norm(old)) }));
  S.tagX = S.tagX.filter(t => norm(t) !== norm(old)); saveTagX();
  S.ftags = S.ftags.filter(t => norm(t) !== norm(old)); saveFilters();
  closeSheet();
  if (changes.length) setTagsMany(changes, 'Étiquette « ' + old + ' » supprimée'); else render();
}
function markSeen(k) { if (!S.tagSeen.includes(k)) { S.tagSeen.push(k); store.set('tagSeen', S.tagSeen); } }

/* Dans la fiche : les étiquettes du livre, à cocher. */
function ficheTagsHTML(b) {
  const tags = tagsOf(b);
  return `<div class="ftags">${tags.map(t => `<button class="ftag" data-act="ftagfilter" data-v="${esc(t)}" aria-label="Voir les livres « ${esc(t)} »">${esc(t)}</button>`).join('')}<button class="ftag add" data-act="ftagedit">${tags.length ? 'Modifier' : '+ Étiquette'}</button></div>`;
}
function openFicheTags(b) { openSheet('<div id="ftp"></div>'); drawFicheTags(b.id); }
function drawFicheTags(id) {
  const p = $('#ftp'), b = byId(id); if (!p || !b) return;
  const tags = allTags(S.books);
  p.dataset.id = id;
  p.innerHTML = `<h3>Étiquettes</h3><p class="msg">${esc(b.titre)}${b.tome ? ', tome ' + esc(b.tome) : ''}</p>
    <div class="tgset">${tags.map(x => `<button class="chip${hasTag(b, x.t) ? ' on' : ''}" data-act="fttog" data-id="${esc(id)}" data-v="${esc(x.t)}" aria-pressed="${hasTag(b, x.t)}">${esc(x.t)}</button>`).join('') || '<p class="msg" style="margin:0">Pas encore d\'étiquette : crée la première.</p>'}</div>
    <form id="ftform" class="tgnew"><input id="ft-new" type="text" maxlength="40" placeholder="Nouvelle étiquette" autocomplete="off" aria-label="Nouvelle étiquette"><button class="btn" type="submit">Ajouter</button></form>
    ${skeyGroup(b) ? `<button class="btn line" style="width:100%;margin-top:12px" data-act="ftser" data-id="${esc(id)}">Appliquer à toute la série (${skeyGroup(b).books.length} tomes)</button>` : ''}
    <div class="btns"><button class="btn alt" data-act="sclose">Terminé</button></div>`;
}
const skeyGroup = b => { if (!b.tome) return null; const g = groupsOf(S.books).find(x => x.key === skey(b)); return g && g.books.length > 1 ? g : null; };
function ficheTagToggle(id, t, force) {
  const b = byId(id); if (!b) return;
  const on = force != null ? force : !hasTag(b, t);
  const next = tagsOf(b).filter(x => norm(x) !== norm(t)); if (on) next.push(t);
  S.tagX = S.tagX.filter(x => norm(x) !== norm(t)); saveTagX();
  setTagsMany([{ b, tags: next }]); drawFicheTags(id);
}

/* ---------- Records ---------- */
function records() {
  const out = [], mine = owned();
  const gs = groupsOf(mine).filter(g => g.books.length > 1).sort((a, b) => b.books.length - a.books.length);
  if (gs[0]) out.push({ k: 'Plus longue série', v: gs[0].books.length + ' tomes', b: gs[0].first, act: 'series', key: gs[0].key });
  const runs = [], fin = [];
  S.books.forEach(b => reads(b).forEach(r => {
    if (r.e !== 'lu') return;
    if (r.f) fin.push({ b, f: r.f });
    if (r.d && r.d.length === 10 && r.f && r.f.length === 10) runs.push({ b, n: daysBetween(r.d, r.f) + 1 });
  }));
  if (runs.length) {
    runs.sort((a, b) => a.n - b.n);
    out.push({ k: 'Lu le plus vite', v: runs[0].n === 1 ? 'en 1 jour' : 'en ' + runs[0].n + ' jours', b: runs[0].b });
    const l = runs[runs.length - 1]; if (runs.length > 1 && l.n > runs[0].n) out.push({ k: 'Plus longue lecture', v: l.n + ' jours', b: l.b });
  }
  const dm = dayMap(), days = Object.keys(dm).sort(); let best = 0, run = 0, prev = null;
  days.forEach(d => { run = prev && addDays(prev, 1) === d ? run + 1 : 1; best = Math.max(best, run); prev = d; });
  if (best > 1) out.push({ k: 'Jours de lecture d\'affilée', v: best + ' jours' });
  const bm = {}; fin.filter(x => x.f.length >= 7).forEach(x => bm[x.f.slice(0, 7)] = (bm[x.f.slice(0, 7)] || 0) + 1);
  const topM = Object.entries(bm).sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0];
  if (topM && topM[1] > 1) out.push({ k: 'Meilleur mois', v: topM[1] + ' livres', sub: monthText(topM[0]) });
  const re = S.books.map(b => ({ b, n: reads(b).filter(r => r.e === 'lu').length })).filter(x => x.n > 1).sort((a, b) => b.n - a.n)[0];
  if (re) out.push({ k: 'Le plus relu', v: re.n + ' fois', b: re.b });
  const top5 = mine.filter(b => starsOf(b) === 5).length; if (top5) out.push({ k: 'Coups de cœur', v: top5 + ' × 5 étoiles' });
  return out;
}
function yearAgo() {
  const d = new Date(), ym = (d.getFullYear() - 1) + '-' + pad(d.getMonth() + 1);
  return finishedIn(ym).map(x => x.b);
}
function recordsHTML() {
  const rs = records(), ago = yearAgo();
  if (!rs.length && !ago.length) return '';
  return `<h2>Records</h2>` +
    (ago.length ? `<button class="nudge" data-act="open" data-id="${esc(ago[0].id)}" style="margin-top:0">${stackMini(ago)}<span style="flex:1;margin-left:12px"><b>Il y a un an</b><span>Tu finissais ${esc(ago[0].titre)}${ago.length > 1 ? ' et ' + (ago.length - 1) + ' autre' + (ago.length > 2 ? 's' : '') : ''}.</span></span>${IC.chev}</button>` : '') +
    `<div class="recs">${rs.map(r => `<${r.b ? 'button' : 'div'} class="rec"${r.b ? ` data-act="${r.act || 'open'}" data-id="${esc(r.b.id)}"${r.key ? ` data-key="${esc(r.key)}"` : ''}` : ''}>${r.b ? coverHTML(r.b) : ''}<div><span>${esc(r.k)}</span><b>${esc(r.v)}</b><small>${esc(r.b ? r.b.titre : r.sub || '')}</small></div></${r.b ? 'button' : 'div'}>`).join('')}</div>`;
}

/* ---------- Achats : où, quand, combien (dans la colonne « achat », lisible : « Librairie Kléber · décembre 2026 · 14,90 € ») ---------- */
function parseAchat(s) {
  const o = { ou: '', q: '', prix: null, offert: false };
  String(s || '').split(/\s*·\s*/).map(x => x.trim()).filter(Boolean).forEach(x => {
    const pm = x.match(/^(\d+(?:[.,]\d{1,2})?)\s*€$/), mm = norm(x).match(/^([a-z]+) (\d{4})$/), ym = x.match(/^(\d{4})(?:-(\d{2}))?$/);
    if (pm) o.prix = parseFloat(pm[1].replace(',', '.'));
    else if (mm && MOIS.some(m => norm(m) === mm[1])) o.q = mm[2] + '-' + pad(MOIS.findIndex(m => norm(m) === mm[1]) + 1);
    else if (ym) o.q = ym[2] ? ym[1] + '-' + ym[2] : ym[1];
    else if (/^offert/i.test(x)) { o.offert = true; o.ou = x.replace(/^offert\s*(par\s*)?/i, '').trim(); }
    else o.ou = o.ou ? o.ou + ' · ' + x : x;
  });
  return o;
}
const euro = n => (Math.round(n * 100) / 100).toFixed(2).replace('.', ',').replace(',00', '') + ' €';
function fmtAchat(o) {
  return [o.offert ? 'Offert' + (o.ou ? ' par ' + o.ou : '') : o.ou, monthText(o.q), o.prix != null && !o.offert ? euro(o.prix) : ''].filter(Boolean).join(' · ');
}
function shops() { const c = {}; S.books.forEach(b => { const a = parseAchat(b.achat); if (a.ou && !a.offert) c[a.ou] = (c[a.ou] || 0) + 1; }); return Object.keys(c).sort((a, b) => c[b] - c[a]); }
let ACH = null;
function openAchat(b) {
  const a = parseAchat(b.achat);
  ACH = { id: b.id, ou: a.ou, q: a.q || (b.achat ? '' : today().slice(0, 7)), prix: a.prix, offert: a.offert };
  openSheet('<div id="achp"></div>'); drawAchat();
}
function keepAchat() { if (!$('#ac-ou')) return; ACH.ou = $('#ac-ou').value.trim(); ACH.q = $('#ac-q').value; const p = $('#ac-p'); if (p) { const v = parseFloat(p.value.replace(',', '.')); ACH.prix = isNaN(v) ? null : v; } }
function drawAchat() {
  const p = $('#achp'), b = byId(ACH.id); if (!p || !b) return;
  p.innerHTML = `<h3>${ACH.offert ? 'Cadeau' : 'Achat'}</h3><p class="msg">${esc(b.titre)}${b.tome ? ', tome ' + esc(b.tome) : ''}</p>
    <div class="seg" style="margin-top:14px"><button data-act="acmode" data-v="0" class="${ACH.offert ? '' : 'on'}">Acheté</button><button data-act="acmode" data-v="1" class="${ACH.offert ? 'on' : ''}">Offert</button></div>
    <label for="ac-ou">${ACH.offert ? 'Offert par' : 'Où'}</label><input id="ac-ou" type="text" list="ac-shops" value="${esc(ACH.ou)}" placeholder="${ACH.offert ? 'Papa, Léa…' : 'Librairie Kléber, Fnac, Angoulême…'}" autocomplete="off"><datalist id="ac-shops">${ACH.offert ? '' : shops().map(s => `<option value="${esc(s)}">`).join('')}</datalist>
    <div class="pair"><div><label for="ac-q">Quand</label><input id="ac-q" type="month" value="${esc(ACH.q && ACH.q.length === 7 ? ACH.q : '')}"></div>
    ${ACH.offert ? '<div></div>' : `<div><label for="ac-p">Prix (€)</label><input id="ac-p" type="text" inputmode="decimal" value="${ACH.prix != null ? String(ACH.prix).replace('.', ',') : ''}" placeholder="facultatif"></div>`}</div>
    <div class="btns"><button class="btn" data-act="acsave">Enregistrer</button>${b.achat ? '<button class="btn danger" data-act="acdel">Effacer</button>' : ''}</div>`;
}
function achatsHTML(y) {
  const list = owned().map(b => ({ b, a: parseAchat(b.achat) })).filter(x => x.a.q && x.a.q.slice(0, 4) === y);
  if (!list.length) return '';
  const bought = list.filter(x => !x.a.offert), gifts = list.length - bought.length;
  const priced = bought.filter(x => x.a.prix != null), total = priced.reduce((s, x) => s + x.a.prix, 0);
  const c = {}; bought.forEach(x => { if (x.a.ou) c[x.a.ou] = (c[x.a.ou] || 0) + 1; });
  const top = Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 4), mx = top.length ? top[0][1] : 1;
  return `<h2>Achats de ${y}</h2><div class="stat3" style="padding-top:4px"><div><b>${bought.length}</b><span>acheté${bought.length > 1 ? 's' : ''}</span></div><div><b>${priced.length ? euro(total) : '·'}</b><span>${priced.length ? 'dépensés' + (priced.length < bought.length ? ', pour ' + priced.length + ' livres' : '') : 'ajoute les prix'}</span></div><div><b>${gifts}</b><span>offert${gifts > 1 ? 's' : ''}</span></div></div>` +
    (top.length ? `<div class="bars" style="margin-top:12px">${top.map(([a, n]) => `<div class="bar" style="grid-template-columns:minmax(0,9em) minmax(0,1fr) 2em"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(a)}</span><i style="width:${n / mx * 100}%;background:var(--warm)"></i><em>${n}</em></div>`).join('')}</div>` : '');
}

/* ================= v4.6 : pile à lire, objectif de l'année ================= */
const pileList = () => owned().filter(b => +b.pile > 0 && !current(b)).sort((a, b) => +a.pile - +b.pile);
const inPile = b => +b.pile > 0;
function pileSet(order) {                     // order : liste d'ids dans l'ordre voulu
  const ops = [];
  order.forEach((id, i) => { const b = byId(id); if (b && String(b.pile) !== String(i + 1)) { b.pile = String(i + 1); const s = notePending(id, { pile: b.pile }); if (s.pile) ops.push({ a: 'update', args: [id, s] }); } });
  if (ops.length) enqueue('batch', [ops]); else save();
}
function pileAdd(b) {
  if (!b || inPile(b)) return;
  const l = pileList(); b.pile = String((l.length ? +l[l.length - 1].pile : 0) + 1);
  const s = notePending(b.id, { pile: b.pile }); if (s.pile) enqueue('update', [b.id, s]); else save();
}
function pileRemove(b) {
  if (!b || !inPile(b)) return;
  b.pile = ''; const s = notePending(b.id, { pile: '' }); if (s.pile != null) enqueue('update', [b.id, s]); else save();
  pileSet(pileList().map(x => x.id));
}
function pileHTML() {
  if (S.guest) return '';
  const p = pileList();
  if (!p.length) return `<button class="nudge pilenudge" data-act="pileopen"><span style="flex:1"><b>Ta pile à lire</b><span>Choisis tes prochains livres : ils t'attendront ici.</span></span>${IC.chev}</button>`;
  return `<div class="pile"><div class="pilehd"><b>À lire</b><span>${p.length}</span><button class="linkish" data-act="pileopen">Gérer</button></div>
    <div class="pilerow">${p.map(b => bookHTML(b, { tag: S.lieu !== 'Tous' && b.lieu && b.lieu !== S.lieu ? b.lieu : '' })).join('')}<button class="pileadd" data-act="pileopen" aria-label="Ajouter à la pile">+</button></div></div>`;
}
/* Que lire ensuite : la suite des séries entamées d'abord, puis ce qui est sous la main. */
function pileSuggest(q) {
  const here = S.lieu !== 'Tous' && S.lieu !== 'Vitrine' ? S.lieu : S.lieuDefault;
  const pool = owned().filter(b => !inPile(b) && !current(b) && !isRead(b));
  if (q) { const n = norm(q); return pool.filter(b => norm([b.titre, b.auteur, b.tome, b.etiquettes].join(' ')).includes(n)).slice(0, 30); }
  const next = [];
  groupsOf(owned()).forEach(g => {
    if (g.books.length < 2 || !g.books.some(isRead)) return;
    const b = g.books.find(x => !isRead(x) && !current(x) && !inPile(x)); if (b) next.push(b);
  });
  const rest = pool.filter(b => !next.includes(b)).sort((a, b) => ((b.lieu === here) - (a.lieu === here)) || (h01(a.id + today()) - h01(b.id + today())));
  return next.sort((a, b) => (b.lieu === here) - (a.lieu === here)).concat(rest).slice(0, 12);
}
let PQ = '';
function openPile() { PQ = ''; openSheet('<div id="pilep"></div>'); drawPile(); }
function drawPile() {
  const p = $('#pilep'); if (!p) return;
  const l = pileList(), sug = pileSuggest(PQ);
  p.innerHTML = `<h3>Ta pile à lire</h3><p class="msg">Les prochains livres que tu veux lire, dans l'ordre. Un livre commencé quitte la pile tout seul.</p>
    ${l.length ? `<div class="list">${l.map((b, i) => `<div class="li"><span class="pnum">${i + 1}</span>${coverHTML(b)}<div><b>${esc(b.titre)}${b.tome ? ' · ' + esc(b.tome) : ''}</b><small>${esc([b.auteur, b.lieu].filter(Boolean).join(' · '))}</small></div>
      <button class="round sm" data-act="pileup" data-id="${esc(b.id)}" aria-label="Monter"${i ? '' : ' disabled'}><svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg></button><button class="round sm" data-act="piledel" data-id="${esc(b.id)}" aria-label="Retirer de la pile">${IC.x}</button></div>`).join('')}</div>` : ''}
    <label>${PQ ? 'Résultats' : 'Que lire ensuite ?'}</label>
    <label class="search" style="margin:0 0 6px"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input id="pile-q" type="search" placeholder="Chercher dans tes non-lus" value="${esc(PQ)}" autocomplete="off" aria-label="Chercher un livre"></label>
    <div class="list" id="pilesug">${pileSugHTML(sug)}</div>`;
}
const pileSugHTML = sug => sug.map(b => `<button class="li" data-act="pileadd" data-id="${esc(b.id)}">${coverHTML(b)}<div><b>${esc(b.titre)}${b.tome ? ' · ' + esc(b.tome) : ''}</b><small>${esc([b.auteur, b.lieu].filter(Boolean).join(' · '))}</small></div><span class="padd">+</span></button>`).join('') || '<p class="msg">Rien à proposer : tout est lu ou déjà dans la pile.</p>';

/* Objectif de l'année : un nombre de livres, une jauge, le rythme. */
const goalOf = y => +((S.prefs.goals || {})[y]) || 0;
function goalHTML(y) {
  const g = goalOf(y), cy = String(new Date().getFullYear()), done = finishedIn(y).length;
  if (!g) {
    if (S.guest || (y !== cy && y !== String(+cy + 1))) return '';
    return `<button class="nudge" data-act="goal" data-v="${y}"><span style="flex:1"><b>Un objectif pour ${y} ?</b><span>Choisis combien de livres tu veux lire cette année.</span></span>${IC.chev}</button>`;
  }
  const now = new Date(), start = new Date(+y, 0, 1), end = new Date(+y + 1, 0, 1);
  const frac = Math.max(0, Math.min(1, (now - start) / (end - start)));
  const expect = g * frac, diff = Math.round(done - expect), left = Math.max(0, g - done);
  const monthsLeft = Math.max(1, 12 - (y === cy ? now.getMonth() : 0));
  const pace = done >= g ? 'Objectif atteint. Bravo.' : y > cy ? 'L\'année n\'a pas commencé.' : y < cy ? (left + ' de moins que prévu.') :
    (diff > 0 ? diff + ' d\'avance sur ton rythme' : diff < 0 ? -diff + ' de retard sur ton rythme' : 'Pile dans le rythme') + (monthsLeft > 1 ? ` · encore ${left}, environ ${Math.ceil(left / monthsLeft)} par mois` : ` · encore ${left} d'ici la fin de l'année`);
  return `<button class="goal" data-act="goal" data-v="${y}"><div class="gh"><span>Objectif ${y}</span><b>${done}<em> / ${g}</em></b></div>
    <div class="gbar"><i style="width:${Math.min(100, done / g * 100)}%"></i>${y === cy && done < g ? `<u style="left:${frac * 100}%"></u>` : ''}</div><small>${pace}</small></button>`;
}
let GY = null;
function openGoal(y) { GY = y; openSheet('<div id="goalp"></div>'); drawGoal(); }
function drawGoal() {
  const p = $('#goalp'); if (!p) return;
  const g = goalOf(GY), last = finishedIn(String(+GY - 1)).length;
  p.innerHTML = `<h3>Objectif ${GY}</h3><p class="msg">Combien de livres veux-tu finir en ${GY} ?${last ? ` L'an dernier : ${last}.` : ''}</p>
    <div class="tgset">${[12, 24, 36, 52].map(n => `<button class="chip${g === n ? ' on' : ''}" data-act="goalset" data-v="${n}">${n} <span>${n === 12 ? '1 par mois' : n === 24 ? '2 par mois' : n === 36 ? '3 par mois' : '1 par semaine'}</span></button>`).join('')}</div>
    <form id="goalform" class="tgnew"><input id="goal-n" type="number" inputmode="numeric" min="1" max="999" value="${g || ''}" placeholder="Autre nombre" aria-label="Nombre de livres"><button class="btn" type="submit">Enregistrer</button></form>
    ${g ? '<div class="btns"><button class="btn danger" data-act="goalset" data-v="0">Retirer l\'objectif</button></div>' : ''}`;
}
function goalSet(n) {
  const goals = Object.assign({}, S.prefs.goals || {});
  if (n > 0) goals[GY] = Math.min(999, n); else delete goals[GY];
  setPref('goals', goals); closeSheet(); render();
  toast(n > 0 ? 'Objectif ' + GY + ' : ' + n + ' livres' : 'Objectif retiré');
}
/* ================= v4.6 : tout depuis l'appli ================= */
const canDo = v => srvNum() >= v;
/* ---------- Sauvegardes ---------- */
let BK = { list: null, msg: '', confirm: null, busy: false };
async function loadBackups() {
  if (!canDo(4.6)) return;
  try { BK.list = await call('backups'); } catch (e) { BK.msg = 'Impossible de lire les sauvegardes : ' + e.message; }
  if (S.tab === 'settings') render();
}
function backupsHTML() {
  if (!canDo(4.6)) return `<p class="hint" style="font-size:14px">Avec le script à jour, l'appli fait une copie complète chaque semaine dans ton Drive, et tu peux revenir en arrière ici.</p>`;
  const l = BK.list;
  return `<p class="hint" style="font-size:14px">Une copie complète de tes livres part dans ton Drive chaque semaine, toute seule (dossier « Ma bibliothèque · sauvegardes », les 12 dernières sont gardées).</p>
    <div class="btns" style="padding:0 20px"><button class="btn alt" data-act="bknow"${BK.busy ? ' disabled' : ''}>${BK.busy ? 'Sauvegarde…' : 'Sauvegarder maintenant'}</button></div>
    ${BK.msg ? `<p class="hint" style="margin-top:8px;color:var(--warm)">${esc(BK.msg)}</p>` : ''}
    ${l == null ? '<p class="hint" style="margin-top:10px">Lecture des sauvegardes…</p>' : l.length ? `<div class="list" style="padding:0 20px">${l.slice(0, 6).map(f => `<div class="li bk"><div><b>${esc(fmtDate(f.at.slice(0, 10)))} à ${esc(f.at.slice(11, 16).replace(':', 'h'))}</b><small>${/auto/.test(f.name) ? 'automatique' : /avant restauration/.test(f.name) ? 'avant une restauration' : 'manuelle'} · ${Math.max(1, Math.round(f.size / 1024))} Ko</small></div>
      <button class="btn ${BK.confirm === f.id ? 'danger' : 'line'} sm" data-act="bkrestore" data-v="${esc(f.id)}">${BK.confirm === f.id ? 'Confirmer' : 'Restaurer'}</button></div>`).join('')}</div>
      ${BK.confirm ? '<p class="hint" style="margin-top:6px">Restaurer remplace tous tes livres par cette copie. L\'état actuel est sauvegardé juste avant, par sécurité.</p>' : ''}` : '<p class="hint" style="margin-top:10px">Pas encore de sauvegarde.</p>'}`;
}
async function backupNow() {
  BK.busy = true; BK.msg = ''; render();
  try { BK.list = await call('backup', ['manuelle']); toast('Sauvegarde faite dans ton Drive'); }
  catch (e) { BK.msg = /Drive|autoris/i.test(e.message) ? 'Ton Drive n\'est pas autorisé : exécute autoriserDrive dans le script (voir le guide).' : e.message; }
  BK.busy = false; render();
}
async function restoreFrom(id) {
  if (BK.confirm !== id) { BK.confirm = id; return render(); }
  BK.confirm = null; BK.busy = true; render(); toast('Restauration en cours…');
  try { await flush(); const r = await call('restoreBackup', [id]); toast(r.books + ' livres restaurés'); S.queue = []; save(); await refresh(); BK.list = null; loadBackups(); }
  catch (e) { BK.msg = 'Restauration impossible : ' + e.message; }
  BK.busy = false; render();
}

/* ---------- Couvertures à l'abri dans ton Drive ---------- */
const isDrive = c => /^https:\/\/(lh3\.googleusercontent\.com|drive\.google\.com)\//.test(c || '');
const outside = () => S.books.filter(b => /^https:\/\//.test(b.couverture || '') && !isDrive(b.couverture));
const KEEP = { run: false, done: 0, fail: 0, total: 0 };
async function keepCovers() {
  if (KEEP.run) { KEEP.run = false; return render(); }
  const list = outside(); KEEP.run = true; KEEP.done = 0; KEEP.fail = 0; KEEP.total = list.length; render();
  for (const b of list) {
    if (!KEEP.run) break;
    try {
      const r = await call('keep', [b.couverture, b.titre + (b.tome ? ' ' + b.tome : '')]);
      const url = r && r.id ? await driveUrl(r.id) : '';
      if (url && byId(b.id)) { const was = b.couverture; tints[(url).slice(0, 120) + url.length] = tints[(was || '').slice(0, 120) + (was || '').length]; patch(b.id, { couverture: url }); KEEP.done++; }
      else KEEP.fail++;
    } catch (e) { KEEP.fail++; if (e.server && /Drive|autoris/i.test(e.message)) { KEEP.run = false; toast('Autorise d\'abord Drive dans le script (voir le guide).'); break; } }
    const el = $('#keepc'); if (el) el.textContent = keepText();
  }
  KEEP.run = false; render();
  if (KEEP.done) toast(KEEP.done + ' couverture' + (KEEP.done > 1 ? 's' : '') + ' à l\'abri dans ton Drive');
}
const keepText = () => KEEP.run ? `En cours : ${KEEP.done + KEEP.fail} sur ${KEEP.total}${KEEP.fail ? ' (' + KEEP.fail + ' introuvables)' : ''}. Garde l'appli ouverte.` :
  (n => n ? `${n} couverture${n > 1 ? 's viennent' : ' vient'} encore d'un site extérieur (Google Books, Open Library…). Si ce site change, elle disparaîtrait.` : 'Toutes tes couvertures sont dans ton Drive.')(outside().length);

/* ---------- Importer une liste ---------- */
let IMP = null;
function openImport() { IMP = { text: '', lieu: S.lieuDefault, type: 'BD', statut: 'possede', rows: [] }; openSheet('<div id="impp"></div>'); drawImport(); }
function parseImport(text) {
  const lines = String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (!lines.length) return [];
  const sep = l => l.includes('\t') ? '\t' : l.includes(';') ? ';' : l.includes(',') && lines.length > 1 && lines.every(x => x.split(',').length === lines[0].split(',').length) ? ',' : null;
  const cells = l => { const sp = sep(l); if (!sp) return [l]; const out = []; let c = '', q = false; for (const ch of l) { if (ch === '"') { q = !q; continue; } if (ch === sp && !q) { out.push(c.trim()); c = ''; continue; } c += ch; } out.push(c.trim()); return out; };
  let head = null, first = cells(lines[0]).map(norm);
  if (first.includes('titre')) { head = first; lines.shift(); }
  return lines.map(l => {
    const c = cells(l);
    if (head) { const o = {}; head.forEach((h, i) => { if (h && c[i] != null) o[h.replace(/ /g, '_')] = c[i]; }); return o; }
    let [titre, tome, auteur] = c;
    if (c.length === 1) { const s = splitTome(titre); titre = s.titre; tome = s.tome; }   // « Blacksad 3 » ou « Blacksad, tome 3 »
    return { titre, tome: tome || '', auteur: auteur || '' };
  }).filter(o => o.titre);
}
function drawImport() {
  const p = $('#impp'); if (!p) return;
  const rows = IMP.rows = parseImport(IMP.text);
  const dups = rows.filter(r => findDup(r.titre, r.tome || '', r.isbn || '')).length;
  p.innerHTML = `<h3>Importer une liste</h3><p class="msg">Colle une liste : un livre par ligne, « Titre ; tome ; auteur » (le tome et l'auteur sont facultatifs). Un tableau copié depuis un Sheet ou un CSV marche aussi.</p>
    <textarea id="imp-t" rows="6" placeholder="Blacksad ; 1 ; Canales, Guarnido&#10;Blacksad ; 2&#10;L'Arabe du futur ; 1 ; Riad Sattouf">${esc(IMP.text)}</textarea>
    <label>Ces livres sont</label><div class="seg"><button data-act="impst" data-v="possede" class="${IMP.statut === 'possede' ? 'on' : ''}">À moi</button><button data-act="impst" data-v="wishlist" class="${IMP.statut === 'wishlist' ? 'on' : ''}">Des envies</button></div>
    <div class="pair">${IMP.statut === 'possede' ? `<div><label for="imp-l">Lieu</label><select id="imp-l">${lieux().map(l => `<option${l === IMP.lieu ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></div>` : '<div></div>'}
      <div><label for="imp-ty">Type</label><select id="imp-ty">${TYPES.map(t => `<option${t === IMP.type ? ' selected' : ''}>${t}</option>`).join('')}</select></div></div>
    <p class="msg" id="imp-c">${impCount(rows, dups)}</p>
    ${rows.length ? `<div class="list impl">${rows.slice(0, 40).map(r => `<div class="li"><div><b>${esc(r.titre)}${r.tome ? ' · ' + esc(r.tome) : ''}</b><small>${esc(r.auteur || '')}${findDup(r.titre, r.tome || '', r.isbn || '') ? ' · <b style="color:var(--warm);display:inline">déjà là, ignoré</b>' : ''}</small></div></div>`).join('')}${rows.length > 40 ? `<p class="msg">… et ${rows.length - 40} autres</p>` : ''}</div>` : ''}
    <div class="btns"><button class="btn" data-act="impgo"${rows.length - dups > 0 ? '' : ' disabled'}>Ajouter ${rows.length - dups} livre${rows.length - dups > 1 ? 's' : ''}</button></div>
    <p class="hint" style="padding:0;margin-top:8px">Les couvertures se cherchent ensuite toutes seules depuis l'écran Couvertures.</p>`;
}
const impCount = (rows, dups) => rows.length ? `${rows.length} ligne${rows.length > 1 ? 's' : ''} lue${rows.length > 1 ? 's' : ''}${dups ? `, dont ${dups} déjà dans ta bibliothèque` : ''}.` : 'Rien à importer pour l\'instant.';
function importGo() {
  const rows = IMP.rows.filter(r => !findDup(r.titre, r.tome || '', r.isbn || ''));
  if (!rows.length) return;
  const list = rows.map(r => Object.assign({ type: IMP.type, statut: IMP.statut, lieu: IMP.statut === 'wishlist' ? '' : IMP.lieu, verifie: 'oui' }, r, { id: undefined }));
  list.forEach(o => { if (!TYPES.includes(o.type)) o.type = IMP.type; });
  const added = addMany(list); closeSheet();
  toast(added.length + ' livre' + (added.length > 1 ? 's ajoutés' : ' ajouté'), () => { added.forEach(r => removeLocal(r.id)); });
}

/* ---------- Montrer à quelqu'un / autre appareil ---------- */
const linkFor = (kind, url, key) => location.origin + location.pathname + '#' + kind + '=' + btoa(url + '|' + key).replace(/\+/g, '-').replace(/\//g, '_');
async function shareLink(title, text, url) {
  try { if (navigator.share) { await navigator.share({ title, text, url }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); toast('Lien copié : colle-le dans un message.'); } catch (e) { prompt('Copie ce lien :', url); }
}
async function guestShare() {
  if (!canDo(4.6)) return toast('Mets d\'abord le script Google à jour (Réglages).');
  try { const r = await call('guest'); S.guestOn = true; render(); shareLink('Ma bibliothèque', 'Voici ma bibliothèque : touche le lien pour la regarder (tu ne peux rien modifier).', linkFor('visite', r.url, r.key)); }
  catch (e) { toast('Impossible de créer le lien : ' + e.message); }
}
async function guestStop() {
  try { await call('guestOff'); S.guestOn = false; render(); toast('Lien visiteur coupé : il ne marche plus.'); } catch (e) { toast(e.message); }
}
function deviceShare() { shareLink('Ma bibliothèque', 'Mon lien de connexion (privé)', linkFor('connexion', S.cfg.url, S.cfg.key)); }
let undoFn = null, toastH;
/* ================= v4.7 : Disques =================
   Un album est une ligne du Sheet comme un livre, avec le type « Album ». Les colonnes en plus (annee, genre,
   format, ecoutes, morceaux) sont créées par le script 4.6. Les albums vivent dans S.albums, à part des livres. */
const isAlbum = b => !!b && b.type === 'Album';
const AL = { i: 0, out: false };
let ALA = null;
const albums = () => S.albums.filter(a => a.statut !== 'wishlist');
const listens = a => String((a && a.ecoutes) || '').split(/[,\s]+/).filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x)).sort();
const genreOf = a => String(a.genre || '').trim() || 'Sans genre';
const whenText = d => d === today() ? 'aujourd\'hui' : d === addDays(today(), -1) ? 'hier' : 'le ' + fmtDate(d);
function albumList() {
  const g = S.agenre;
  const l = g === '__wish' ? S.albums.filter(a => a.statut === 'wishlist') : albums().filter(a => !g || genreOf(a) === g);
  return l.sort((a, b) => genreOf(a).localeCompare(genreOf(b), 'fr') || norm(a.auteur).localeCompare(norm(b.auteur)) || String(a.annee || '').localeCompare(String(b.annee || '')) || norm(a.titre).localeCompare(norm(b.titre)));
}
const sleeveHTML = a => `<span class="slv"><span class="sface" style="background:${hashColor(a.titre + '|' + a.auteur)}"><em>${esc(a.auteur)}</em><b>${esc(a.titre)}</b></span>${okCover(a.couverture) ? `<img src="${esc(a.couverture)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ''}</span>`;
/* Une pochette introuvable (lien mort) laisse voir la pochette dessinée dessous. */
document.addEventListener('error', e => { const t = e.target; if (t && t.tagName === 'IMG' && t.parentNode && t.parentNode.classList && t.parentNode.classList.contains('slv')) t.remove(); }, true);
const collSwitch = () => S.guest && !S.albums.length ? '' : `<div class="csw" role="tablist"><button data-act="coll" data-v="livres" role="tab" aria-selected="${S.coll !== 'disques'}" class="${S.coll !== 'disques' ? 'on' : ''}">Livres</button><button data-act="coll" data-v="disques" role="tab" aria-selected="${S.coll === 'disques'}" class="${S.coll === 'disques' ? 'on' : ''}">Disques</button></div>`;
const albumMeta = a => [a.auteur, a.annee, a.format].filter(Boolean).join(' · ');
const discsReady = () => S.guest || !S.srv || !S.online || canDo(4.6);

function renderDisques() {
  const mine = albums(), wish = S.albums.length - mine.length, ym = today().slice(0, 7);
  const month = S.albums.reduce((n, a) => n + listens(a).filter(d => d.startsWith(ym)).length, 0);
  const genres = {}; mine.forEach(a => genres[genreOf(a)] = (genres[genreOf(a)] || 0) + 1);
  if ((S.agenre === '__wish' && !wish) || (S.agenre && S.agenre !== '__wish' && !genres[S.agenre])) S.agenre = '';
  const list = albumList(), gk = Object.keys(genres).sort((a, b) => a.localeCompare(b, 'fr'));
  const icBac = '<svg viewBox="0 0 24 24"><rect x="5" y="9" width="14" height="11" rx="1"/><path d="M7 6h10M9 3h6"/></svg>', icMur = '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/></svg>';
  app.innerHTML = collSwitch() + header('Disques', S.albums.length ? `<div class="vsw" role="group" aria-label="Affichage des disques"><button data-act="aview" data-v="bac" class="${S.aview !== 'mur' ? 'on' : ''}" aria-label="Bac" aria-pressed="${S.aview !== 'mur'}">${icBac}</button><button data-act="aview" data-v="mur" class="${S.aview === 'mur' ? 'on' : ''}" aria-label="Mur de pochettes" aria-pressed="${S.aview === 'mur'}">${icMur}</button></div>` : '') +
    `<p class="sub">${mine.length} album${mine.length > 1 ? 's' : ''}${month ? ` · ${month} écoute${month > 1 ? 's' : ''} ce mois-ci` : ''} <span id="sync" class="sync"></span></p>` +
    (!discsReady() ? `<button class="nudge" data-act="settings"><span style="flex:1"><b>Mets d'abord à jour le script Google</b><span>Les disques ont besoin de la version 4.6 du script pour être gardés dans ton Sheet.</span></span>${IC.chev}</button>` : '') +
    (!S.albums.length ? `<div class="empty"><b>Ton bac est vide</b>Range ici les albums qui comptent pour toi, comme chez le disquaire. Tape un titre, la pochette arrive toute seule.${S.guest ? '' : '<div class="btns" style="justify-content:center"><button class="btn" data-act="aladd" style="flex:0 1 auto">Ajouter un premier album</button></div>'}</div>` :
      `<div class="chips"><button class="chip${!S.agenre ? ' on' : ''}" data-act="agenre" data-v="">Tous <span>${mine.length}</span></button>${gk.length > 1 || gk[0] !== 'Sans genre' ? gk.map(g => `<button class="chip${S.agenre === g ? ' on' : ''}" data-act="agenre" data-v="${esc(g)}">${esc(g)} <span>${genres[g]}</span></button>`).join('') : ''}${wish ? `<button class="chip${S.agenre === '__wish' ? ' on' : ''}" data-act="agenre" data-v="__wish">À écouter <span>${wish}</span></button>` : ''}</div>` +
      (list.length ? (S.aview === 'mur' ? `<div class="mur">${list.map(a => `<button class="malb" data-act="open" data-id="${esc(a.id)}">${sleeveHTML(a)}<b>${esc(a.titre)}</b><small>${esc(a.auteur)}</small></button>`).join('')}</div>` : `<div id="bac">${bacHTML(list)}</div>`)
        : `<div class="empty"><b>Rien ici pour l'instant</b>Les albums que tu veux découvrir iront dans « À écouter ».</div>`));
}
/* Le bac : l'album de devant en grand, les suivants dépassent derrière, avec un intercalaire à chaque changement de genre. */
function bacHTML(list, anim) {
  AL.i = Math.max(0, Math.min(AL.i, list.length - 1));
  const n = Math.min(5, list.length - 1 - AL.i), a0 = list[AL.i]; let h = '';
  for (let k = n; k >= 0; k--) {
    const a = list[AL.i + k], prev = list[AL.i + k - 1];
    h += `<button class="bslv${k === 0 && anim ? ' ' + anim : ''}" style="--k:${k}" data-act="${k ? 'bacgo' : 'open'}" data-v="${AL.i + k}" data-id="${esc(a.id)}" aria-label="${esc(a.titre + ', ' + a.auteur)}"${k ? ' tabindex="-1"' : ''}>${sleeveHTML(a)}</button>`;
    if (k > 0 && !S.agenre && prev && genreOf(prev) !== genreOf(a)) h += `<span class="inter${k % 2 ? ' r' : ''}" style="--k:${k - .5}"><i>${esc(genreOf(a))}</i></span>`;
  }
  return `<div class="bac" style="--n:${n}">${h}</div>
    <div class="baccap"><div><b>${esc(a0.titre)}</b><span>${esc(albumMeta(a0) || 'Artiste inconnu')}</span></div>
    <div class="bacnav"><button class="round sm" data-act="bacgo" data-v="${AL.i - 1}" aria-label="Album précédent"${AL.i ? '' : ' disabled'}><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button><span>${AL.i + 1} sur ${list.length}</span><button class="round sm" data-act="bacgo" data-v="${AL.i + 1}" aria-label="Album suivant"${AL.i < list.length - 1 ? '' : ' disabled'}>${IC.chev}</button></div></div>
    ${list.length > 1 ? '<p class="hint bachint">Glisse la pochette vers la gauche pour feuilleter le bac.</p>' : ''}`;
}
function bacGo(i) {
  const list = albumList(), el = $('#bac'); if (!el || i < 0 || i >= list.length || i === AL.i) return;
  const fwd = i > AL.i, front = el.querySelector('.bslv[style*="--k:0"]');
  const draw = () => { AL.i = i; const e2 = $('#bac'); if (e2) e2.innerHTML = bacHTML(list, fwd ? '' : 'back'); };
  if (fwd && front && !matchMedia('(prefers-reduced-motion: reduce)').matches) { front.classList.add('flick'); setTimeout(draw, 150); } else draw();
}
(() => {
  let g = null;
  document.addEventListener('touchstart', e => { const t = e.touches[0]; g = e.touches.length === 1 && e.target.closest && e.target.closest('.bac') ? { x: t.clientX, y: t.clientY } : null; }, { passive: true });
  document.addEventListener('touchend', e => {
    if (!g) return; const t = e.changedTouches[0], dx = t.clientX - g.x, dy = t.clientY - g.y; g = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.3) { AL.swiped = Date.now(); bacGo(AL.i + (dx < 0 ? 1 : -1)); }
  });
})();

/* ---------- Fiche d'un album ---------- */
function ficheTint(f, b) {
  f.style.setProperty('--tint', tints[(b.couverture || '').slice(0, 120) + (b.couverture || '').length] || shade(hashColor(b.titre + '|' + b.auteur)));
  if (okCover(b.couverture)) tintOf(b).then(c => { if (ficheId === b.id) { f.style.setProperty('--tint', c); f.style.setProperty('--tintdark', c); document.querySelector('meta[name=theme-color]').content = c; } });
}
function drawAlbum(f, a) {
  const ls = listens(a), wish = a.statut === 'wishlist', n = starsOf(a), last = ls[ls.length - 1];
  const gl = [...new Set(S.albums.map(x => String(x.genre || '').trim()).filter(Boolean))].sort((x, y) => x.localeCompare(y, 'fr'));
  f.innerHTML = `<div class="in">
    <div class="fbar"><button class="back" data-act="close"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>Disques</button>
    <button class="round" data-act="aledit" aria-label="Modifier le titre ou l'artiste"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg></button></div>
    <button class="rec${AL.out ? ' out' : ''}" data-act="disc" aria-label="Sortir le disque de sa pochette"><span class="vin"></span>${sleeveHTML(a)}</button>
    <p class="fhint">${AL.out ? 'Touche pour ranger le disque' : 'Touche la pochette pour sortir le disque'}</p>
    <h1>${esc(a.titre)}</h1><p class="fmeta">${esc(albumMeta(a))}${wish ? ' · à écouter' : ''}</p>
    <div class="btns"><button class="btn" data-act="allisten">${wish ? 'Je l\'ai écouté' : 'Je l\'écoute'}</button></div>
    <p class="alcount">${ls.length ? `Écouté ${ls.length} fois, la dernière ${whenText(last)}` : 'Pas encore d\'écoute notée'}</p>
    <div class="stars"><span>Ma note${n ? ' <b>' + String(n).replace('.', ',') + '</b>' : ''}</span><div>${[1, 2, 3, 4, 5].map(i => `<button data-act="star" data-v="${i}" class="${i <= n ? 'on' : i - .5 === n ? 'half' : ''}" aria-label="${i} sur 5 (touche la moitié gauche pour ${i - .5})">${STAR}<span class="sf">${STAR}</span></button>`).join('')}</div></div>
    <label for="phrase">Ma phrase sur cet album</label><textarea id="phrase" class="voice" rows="2" maxlength="280" placeholder="Ce que j'en retiens, en une phrase">${esc(a.phrase)}</textarea>
    <div class="kv">
      <div><span>Mes morceaux</span><input id="al-mor" type="text" value="${esc(a.morceaux)}" placeholder="tes préférés" autocomplete="off"></div>
      <div><span>Genre</span><input id="al-gen" type="text" list="al-gens" value="${esc(a.genre)}" placeholder="rap, jazz…" autocomplete="off"><datalist id="al-gens">${gl.map(g => `<option value="${esc(g)}">`).join('')}</datalist></div>
      <div><span>Année</span><input id="al-an" type="text" inputmode="numeric" maxlength="4" value="${esc(a.annee)}" placeholder="année"></div>
      <div><span>Je l'ai en</span><select id="al-fmt">${['', 'CD', 'Vinyle', 'Cassette'].map(x => `<option value="${x}"${x === (a.format || '') ? ' selected' : ''}>${x || 'Streaming'}</option>`).join('')}</select></div>
    </div>
    ${ls.length ? `<label>Mes écoutes</label><div class="ecs">${ls.slice().reverse().slice(0, 8).map((d, i) => `<span class="ec">${esc(whenText(d).replace(/^le /, ''))}<button class="alx" data-act="aldel" data-v="${ls.length - 1 - i}" aria-label="Supprimer cette écoute">×</button></span>`).join('')}${ls.length > 8 ? `<span class="ec more">et ${ls.length - 8} avant</span>` : ''}</div>` : ''}
    <div class="btns"><button class="btn line" data-act="alcover">Changer la pochette</button>${wish ? '' : '<button class="btn line" data-act="alwish">Remettre à écouter</button>'}<button class="btn danger" data-act="delete">Supprimer</button></div>
  </div>`;
}
function addAlbum(o) {
  const row = { id: uid(), titre: o.titre || '', tome: '', auteur: o.auteur || '', type: 'Album', lieu: '', statut: o.statut || 'possede', couverture: o.couverture || '', ajoute_le: today(),
    note: '', isbn: '', verifie: 'oui', lecture: '', etoiles: '', lectures: '', phrase: '', achat: '', emplacement: '', edition: '', etiquettes: '',
    annee: o.annee || '', genre: o.genre || '', format: '', ecoutes: '', morceaux: '' };
  S.albums.push(row); enqueue('add', [row]);
  S.agenre = row.statut === 'wishlist' ? '__wish' : ''; AL.i = Math.max(0, albumList().indexOf(row));
  render(); return row;
}

/* ---------- Ajouter un album : recherche de la pochette ---------- */
function jsonp(url) {
  return new Promise((res, rej) => {
    const cb = '__bibj' + uid(), s = document.createElement('script');
    const done = () => { clearTimeout(h); try { delete window[cb]; } catch (e) {} s.remove(); };
    const h = setTimeout(() => { done(); rej(new Error('délai')); }, 8000);
    window[cb] = d => { done(); res(d); };
    s.onerror = () => { done(); rej(new Error('réseau')); };
    s.src = url + '&callback=' + cb; document.head.appendChild(s);
  });
}
const cleanAlbum = t => String(t || '').replace(/\s*[\(\[](deluxe|remaster|bonus|expanded|édition|edition|version|anniversary)[^\)\]]*[\)\]]\s*$/i, '').replace(/\s+-\s+(single|ep)$/i, '').trim();
async function searchAlbums(q) {
  try {
    const d = await jsonp('https://itunes.apple.com/search?media=music&entity=album&country=FR&limit=15&term=' + encodeURIComponent(q));
    const r = (d.results || []).filter(x => x.collectionName).map(x => ({ titre: cleanAlbum(x.collectionName), auteur: x.artistName || '', annee: String(x.releaseDate || '').slice(0, 4), genre: x.primaryGenreName || '',
      couverture: String(x.artworkUrl100 || '').replace(/\/100x100bb\./, '/600x600bb.').replace(/^http:/, 'https:') }));
    if (r.length) return r;
  } catch (e) {}
  const r = await fetch('https://musicbrainz.org/ws/2/release-group/?fmt=json&limit=12&query=' + encodeURIComponent(q)), d = await r.json();
  return (d['release-groups'] || []).filter(x => !x['primary-type'] || /Album|EP/.test(x['primary-type'])).map(x => ({ titre: x.title || '', auteur: (x['artist-credit'] || []).map(c => c.name).join(', '), annee: String(x['first-release-date'] || '').slice(0, 4), genre: '',
    couverture: 'https://coverartarchive.org/release-group/' + x.id + '/front-500' }));
}
function openAlbumAdd(pre) {
  ALA = Object.assign({ q: '', res: null, statut: S.agenre === '__wish' ? 'wishlist' : 'possede', busy: false, msg: '', coverFor: null, manual: false }, pre || {});
  openSheet('<div id="alap"></div>'); drawAlbumAdd();
  if (ALA.q) runAlbumSearch(); else { const i = $('#al-q'); if (i) i.focus(); }
}
function drawAlbumAdd() {
  const p = $('#alap'), a = ALA; if (!p || !a) return;
  if (a.manual) {
    p.innerHTML = `<h3>Ajouter sans pochette</h3><form id="almform"><label for="alm-t">Album</label><input id="alm-t" type="text" value="${esc(a.q)}" autocomplete="off">
      <label for="alm-a">Artiste</label><input id="alm-a" type="text" autocomplete="off"><div class="btns"><button class="btn alt" type="button" data-act="almback">Retour</button><button class="btn" type="submit">Ajouter</button></div></form>`;
    return;
  }
  p.innerHTML = `<h3>${a.coverFor ? 'Changer la pochette' : 'Ajouter un album'}</h3>
    ${a.coverFor ? '' : `<div class="seg" style="margin-top:14px"><button data-act="alstat" data-v="possede" class="${a.statut === 'possede' ? 'on' : ''}">Dans mon bac</button><button data-act="alstat" data-v="wishlist" class="${a.statut === 'wishlist' ? 'on' : ''}">À écouter</button></div>`}
    <form id="alform" style="display:flex;gap:8px;margin-top:12px"><input id="al-q" type="search" placeholder="Album ou artiste" value="${esc(a.q)}" autocomplete="off" aria-label="Rechercher un album"><button class="btn" type="submit">Chercher</button></form>
    <p class="msg">${a.busy ? 'Recherche…' : esc(a.msg)}</p>
    ${a.res && a.res.length ? `<div class="alres">${a.res.map((r, i) => `<button class="li" data-act="alpick" data-v="${i}"><span class="slvm">${sleeveHTML(r)}</span><div><b>${esc(r.titre)}</b><small>${esc([r.auteur, r.annee].filter(Boolean).join(' · '))}</small></div></button>`).join('')}</div>` : ''}
    ${a.coverFor ? (a.res ? '<div class="btns"><button class="btn line" data-act="alnocover">Retirer la pochette</button></div>' : '') : (a.res ? '<div class="btns"><button class="btn line" data-act="almanual">Il n\'est pas dans la liste</button></div>' : '')}`;
}
async function runAlbumSearch() {
  const a = ALA, q = String(a.q || '').trim(); if (!q) return;
  a.busy = true; a.msg = ''; drawAlbumAdd();
  try { a.res = await searchAlbums(q); a.msg = a.res.length ? '' : 'Rien trouvé. Essaie avec l\'artiste en plus.'; }
  catch (e) { a.res = []; a.msg = 'Recherche impossible pour le moment (pas de réseau ?).'; }
  a.busy = false; if (ALA === a) drawAlbumAdd();
}
const albumDup = (t, au) => S.albums.find(x => norm(x.titre) === norm(t) && (!au || !x.auteur || norm(x.auteur) === norm(au)));
function albumPick(r) {
  const a = ALA;
  if (a.coverFor) { closeSheet(); return patch(a.coverFor, { couverture: r.couverture }, 'Pochette changée'); }
  const dup = albumDup(r.titre, r.auteur);
  if (dup) { closeSheet(); toast('Tu as déjà « ' + dup.titre + ' »' + (dup.statut === 'wishlist' ? ' dans « À écouter ».' : ' dans ton bac.')); return; }
  if (!discsReady()) { toast('Mets d\'abord à jour le script Google (Réglages).'); return; }
  closeSheet();
  const row = addAlbum(Object.assign({}, r, { statut: a.statut }));
  toast(a.statut === 'wishlist' ? 'Ajouté dans « À écouter »' : 'Rangé dans ton bac', () => removeLocal(row.id));
}
function openAlbumEdit(a) {
  openSheet(`<h3>Modifier l'album</h3><label for="ale-t">Album</label><input id="ale-t" type="text" value="${esc(a.titre)}"><label for="ale-a">Artiste</label><input id="ale-a" type="text" value="${esc(a.auteur)}">
    <div class="btns"><button class="btn" data-act="alesave" data-id="${esc(a.id)}">Enregistrer</button></div>`);
}

function toast(t, undo) {
  $('#toastT').textContent = t; undoFn = undo || null; $('#undo').hidden = !undo; $('#toast').hidden = false;
  clearTimeout(toastH); toastH = setTimeout(() => { $('#toast').hidden = true; undoFn = null; }, undo ? 6000 : 3000);
}
$('#undo').addEventListener('click', () => { const f = undoFn; $('#toast').hidden = true; undoFn = null; if (f) f(); });

/* ================= Événements ================= */
const GUEST_OK = new Set(['open', 'close', 'flip', 'series', 'search', 'lieu', 'month', 'ftype', 'ftag', 'fclear', 'view', 'vitk', 'dphoto', 'sclose', 'ftagfilter', 'connect', 'paste', 'coll', 'aview', 'agenre', 'bacgo', 'disc']);
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act],[data-tab],#add'); if (!t) return;
  if (t.id === 'add') return S.guest ? null : S.tab === 'lib' && S.coll === 'disques' ? openAlbumAdd() : openAdd();
  if (t.dataset.tab) { S.tab = t.dataset.tab; store.set('tab', S.tab); S.searching = false; S.q = ''; window.scrollTo(0, 0); return render(); }
  const act = t.dataset.act, id = t.dataset.id, v = t.dataset.v, b = id ? byId(id) : ficheId ? byId(ficheId) : null;
  if (S.guest && !GUEST_OK.has(act)) return;   // lien visiteur : on regarde seulement
  switch (act) {
    /* v4.7 : disques */
    case 'coll': S.coll = v; store.set('coll', v); S.searching = false; S.q = ''; window.scrollTo(0, 0); return render();
    case 'aview': S.aview = v; store.set('aview', v); return render();
    case 'agenre': S.agenre = v; AL.i = 0; return render();
    case 'bacgo': return bacGo(+v);
    case 'aladd': return openAlbumAdd();
    case 'alstat': ALA.statut = v; ALA.q = $('#al-q').value; return drawAlbumAdd();
    case 'alpick': return albumPick(ALA.res[+v]);
    case 'almanual': ALA.manual = true; ALA.q = $('#al-q').value; return drawAlbumAdd();
    case 'almback': ALA.manual = false; return drawAlbumAdd();
    case 'alnocover': { const x = ALA.coverFor; closeSheet(); return patch(x, { couverture: '' }, 'Pochette retirée'); }
    case 'disc': AL.out = !AL.out; $('.fiche .rec').classList.toggle('out', AL.out); $('.fiche .fhint').textContent = AL.out ? 'Touche pour ranger le disque' : 'Touche la pochette pour sortir le disque'; return;
    case 'allisten': { const f = { ecoutes: listens(b).concat(today()).join(',') }; if (b.statut === 'wishlist') f.statut = 'possede'; return patch(b.id, f, 'Écoute notée'); }
    case 'aldel': { const ls = listens(b); ls.splice(+v, 1); return patch(b.id, { ecoutes: ls.join(',') }, 'Écoute supprimée'); }
    case 'alwish': return patch(b.id, { statut: 'wishlist' }, 'Rangé dans « À écouter »');
    case 'aledit': return openAlbumEdit(b);
    case 'alesave': { const x = byId(id); closeSheet(); return patch(x.id, { titre: $('#ale-t').value.trim() || x.titre, auteur: $('#ale-a').value.trim() }, 'Modifié'); }
    case 'alcover': return openAlbumAdd({ coverFor: b.id, q: [b.titre, b.auteur].filter(Boolean).join(' ') });
    case 'open':
      if (AL.swiped && Date.now() - AL.swiped < 400) return;
      AL.out = false;
      ficheFrom = !sheet.hidden && $('#serp') && serKey ? serKey : null;   // on reviendra à la série
      if (!sheet.hidden) closeSheet();
      t.classList.add('pull');
      if (t.classList.contains('sp')) { setTimeout(() => openFiche(id, t), 170); setTimeout(() => t.classList.remove('pull'), 700); return; }
      setTimeout(() => t.classList.remove('pull'), 300); return openFiche(id, t);
    /* v4.6 */
    case 'pileopen': return swapTo(openPile);
    case 'pileadd': { const x = byId(id); pileAdd(x); render(); drawPile(); return; }
    case 'piledel': { const x = byId(id); pileRemove(x); render(); refreshFiche(); return drawPile(); }
    case 'pileup': { const l = pileList().map(x => x.id), i = l.indexOf(id); if (i > 0) { l.splice(i, 1); l.splice(i - 1, 0, id); pileSet(l); render(); drawPile(); } return; }
    case 'pile': { if (inPile(b)) { pileRemove(b); toast('Retiré de ta pile'); } else { pileAdd(b); toast('Ajouté à ta pile à lire', () => { pileRemove(b); render(); refreshFiche(); }); } render(); return refreshFiche(); }
    case 'goal': return openGoal(v);
    case 'goalset': return goalSet(+v);
    case 'bknow': return backupNow();
    case 'bkrestore': return restoreFrom(v);
    case 'keep': return keepCovers();
    case 'import': return swapTo(openImport);
    case 'impst': IMP.statut = v; IMP.text = $('#imp-t').value; return drawImport();
    case 'impgo': return importGo();
    case 'guestshare': return guestShare();
    case 'gueststop': return guestStop();
    case 'deviceshare': return deviceShare();
    case 'paste': { try { const txt = await navigator.clipboard.readText(); $('#link').value = txt; const c = readConnect(txt); if (c) return connect(c); $('#wmsg').textContent = 'Ce lien ne ressemble pas à un lien de connexion.'; } catch (err) { $('#wmsg').textContent = 'Colle le lien dans la case, puis touche Se connecter.'; } return; }
    /* v4.5 */
    case 'ftype': S.ftype = S.ftype === v ? '' : v; saveFilters(); return render();
    case 'ftag': return toggleTagFilter(v);
    case 'fclear': S.ftype = ''; S.ftags = []; saveFilters(); return render();
    case 'tags': return swapTo(openTags);
    case 'tgback': TG = { mode: 'list' }; return drawTags();
    case 'tgsug': { const sd = SEEDS[+v], ex = allTags(S.books).find(x => norm(x.t) === norm(sd.tag)); const sel = new Set(S.books.filter(x => hasTag(x, sd.tag) || sd.test(x)).map(x => x.id)); return openPick({ name: ex ? ex.t : sd.tag, orig: ex ? ex.t : null, sel, seed: +v, why: sd.why }); }
    case 'tgmanga': { const l = mangaMatches(); return openPick({ kind: 'manga', name: 'Manga', pool: l.map(x => x.id), sel: new Set(l.map(x => x.id)) }); }
    case 'tgedit': return openPick({ name: v, orig: v });
    case 'tgtog': return pickToggle(t.dataset.key);
    case 'tgsave': return pickSave();
    case 'tgdel': return pickDelete();
    case 'ftagedit': return openFicheTags(b);
    case 'fttog': return ficheTagToggle(id, v);
    case 'ftser': { const x = byId(id), g = skeyGroup(x); if (!g) return; const tg = tagsOf(x); setTagsMany(g.books.map(y => ({ b: y, tags: [...new Set(tagsOf(y).filter(z => !tg.some(w => norm(w) === norm(z))).concat(tg))] })), 'Étiquettes appliquées aux ' + g.books.length + ' tomes'); return drawFicheTags(id); }
    case 'ftagfilter': closeFiche(); S.tab = 'lib'; store.set('tab', 'lib'); S.searching = false; S.q = ''; S.ftype = ''; S.ftags = [v]; saveFilters(); window.scrollTo(0, 0); return render();
    case 'achat': return openAchat(b);
    case 'acmode': keepAchat(); ACH.offert = v === '1'; if (ACH.offert) ACH.ou = ''; return drawAchat();
    case 'acsave': { keepAchat(); const x = byId(ACH.id); closeSheet(); return patch(x.id, { achat: fmtAchat(ACH) }, 'Achat noté'); }
    case 'acdel': { const x = byId(ACH.id); closeSheet(); return patch(x.id, { achat: '' }, 'Achat effacé'); }
    /* v4.4 */
    case 'view': return setView(v);
    case 'vitk': S.vitK = v; return drawShelf([], false);
    case 'ded': return openDed(b);
    case 'dsave': return saveDed();
    case 'ddel': { const x = byId(DED.id); closeSheet(); if (x) { ficheBack = false; setDed(x, null, 'Dédicace retirée'); } return; }
    case 'dphoto': { const x = byId(id), d = x && dedOf(x); if (d && d.p) openPhoto(d.p, x.titre + (x.tome ? ', tome ' + x.tome : '') + ' · ' + dedLine(d)); return; }
    case 'series': return openSeries(t.dataset.key);
    case 'search': S.searching = !S.searching; if (!S.searching) S.q = ''; return render();
    case 'lieu': S.lieu = v; store.set('lieu', v); return render();
    case 'month': { const [y, m] = S.ym.split('-').map(Number), d = new Date(y, m - 1 + +v, 1); S.ym = d.getFullYear() + '-' + pad(d.getMonth() + 1); return render(); }
    case 'past': return openPast();
    case 'connect': { const c = readConnect($('#link').value); if (!c) { $('#wmsg').textContent = 'Ce lien ne ressemble pas à un lien de connexion.'; return; } return connect(c); }
    case 'close': return closeFiche();
    case 'flip': ficheBack = !ficheBack; $('.fiche .flip').classList.toggle('back', ficheBack); $('.fiche .fhint').textContent = flipHint(b && dedOf(b)); return;
    case 'start': { const rs = reads(b).filter(r => r.d || r.f || r.e !== 'lu' || reads(b).length > 1); rs.push({ d: today(), f: '', e: 'encours' }); return setReads(b, rs.length ? rs : [{ d: today(), f: '', e: 'encours' }], 'Bonne lecture !'); }
    case 'finish': { const rs = reads(b); const r = rs.find(x => x.e === 'encours'); r.e = 'lu'; r.f = today(); return setReads(b, rs, 'Fini ! Pense à le noter.'); }
    case 'drop': { const rs = reads(b); const r = rs.find(x => x.e === 'encours'); r.e = 'abandon'; r.f = today(); return setReads(b, rs, 'Lecture abandonnée'); }
    case 'readpast': { const rs = reads(b); rs.push({ d: '', f: '', e: 'lu' }); setReads(b, rs, 'Noté comme lu. Tu peux préciser la date plus bas.'); return; }
    case 'delread': { const rs = reads(b); rs.splice(+v, 1); return setReads(b, rs, 'Lecture supprimée'); }
    case 'star': { const r = t.getBoundingClientRect(), half = e.clientX && e.clientX - r.left < r.width / 2, x = +v - (half ? .5 : 0); const n = x === starsOf(b) ? '' : String(x); return patch(b.id, { etoiles: n }); }
    case 'bought': return buy(b);
    case 'towish': return patch(b.id, { statut: 'wishlist' }, 'Déplacé dans tes envies');
    case 'delete': return removeLocal(b.id);
    case 'edit': return openEdit(b);
    case 'cover': return openCover(b);
    case 'esave': { const x = byId(id); closeSheet(); return patch(x.id, { titre: $('#e-t').value.trim() || x.titre, tome: $('#e-to').value.trim(), auteur: $('#e-au').value.trim(), type: $('#e-ty').value }, 'Modifié'); }
    case 'sclose': return closeSheet();
    case 'cpick': { const r = covS.res[+v]; closeSheet(); const f = { couverture: r.couverture, verifie: 'oui' }; if (r.isbn && !byId(covS.id).isbn) f.isbn = r.isbn; tintOf(Object.assign({}, byId(covS.id), f)); return patch(covS.id, f, 'Couverture changée'); }
    case 'cnone': closeSheet(); return patch(covS.id, { couverture: 'aucune' }, 'Couverture retirée');
    case 'cscan': return scanFor(byId(covS.id));
    case 'ascan': {
      Object.assign(addS.pick, { titre: $('#a-t').value.trim(), tome: $('#a-to').value.trim(), auteur: $('#a-au').value.trim(), type: $('#a-ty').value });
      return Scan.open({ title: addS.pick.titre || 'Nouveau livre', subtitle: 'Couverture', onDone: c => { addS.scan = c; addS.pick.couverture = smallCover(c); drawAdd(); } });
    }
    case 'covers': S.tab = 'covers'; window.scrollTo(0, 0); return render();
    case 'covclose': S.tab = 'lib'; window.scrollTo(0, 0); return render();
    case 'autofill': return AF.run ? (AF.run = false) : autoFill();
    case 'tristart': return openTri(triQueue(t.dataset.v || 'all'), 0);
    case 'tri': { const q = triQueue(t.dataset.v || 'all'); return openTri(q, Math.max(0, q.indexOf(id))); }
    case 'tsel': T.sel = v; document.querySelectorAll('.tile').forEach(x => x.classList.toggle('sel', x.dataset.v === v)); return triBar();
    case 'tok': return triApply();
    case 'tskip': return triNext();
    case 'tprev': if (T.i > 0) { T.i--; T.sel = null; drawTri(); } return;
    case 'tclose': return closeTri();
    case 'tscan': return triScan();
    case 'astat': addS.statut = v; return drawAdd();
    case 'alieu': addS.lieu = v; return drawAdd();
    case 'apick': { const r = Object.assign({}, addS.res[+v]); const s = splitTome(r.titre); if (!r.tome) Object.assign(r, s); addS.pick = r; return drawAdd(); }
    case 'amanual': addS.pick = { titre: addS.q, tome: '', auteur: '', couverture: '', isbn: '' }; return drawAdd();
    case 'aback': addS.pick = null; return drawAdd();
    case 'asave': {
      const titre = $('#a-t').value.trim(); if (!titre) return;
      const row = addLocal({ titre, tome: $('#a-to').value.trim(), auteur: $('#a-au').value.trim(), type: $('#a-ty').value, statut: addS.statut,
        lieu: addS.statut === 'wishlist' ? '' : addS.lieu || S.lieuDefault, couverture: addS.pick.couverture || '', isbn: addS.pick.isbn || '', verifie: addS.scan ? 'scan' : 'oui' });
      closeSheet(); if (addS.scan) saveCover(row.id, addS.scan, true); toast(addS.statut === 'wishlist' ? 'Ajouté à tes envies' : 'Ajouté à ' + row.lieu, () => removeLocal(row.id)); return;
    }
    case 'seradd': { const g = groupsOf(S.books).find(x => x.key === t.dataset.key); closeSheet(); const nums = g.books.map(x => tomeNum(x.tome)).filter(n => n != null);
      return openAdd({ q: g.first.titre + ' ' + (nums.length ? Math.max(...nums) + 1 : ''), statut: 'possede', type: g.first.type }); }
    case 'wishnext': {
      const s = nextTomes().find(x => x.key === t.dataset.key); if (!s) return;
      const row = addLocal({ titre: s.g.first.titre, tome: String(s.n), auteur: s.g.first.auteur, type: s.g.first.type, statut: 'wishlist' });
      toast('Tome ' + s.n + ' ajouté à tes envies', () => removeLocal(row.id));
      searchBooks(s.g.first.titre + ' ' + s.n + ' ' + (s.g.first.auteur || '').split(',')[0]).then(rs => {
        const n = String(s.n), best = rs.find(r => norm(r.titre).includes(norm(s.g.first.titre).split(' ')[0]) && new RegExp('(^|\\D)' + n + '(\\D|$)').test(r.titre));
        if (best && byId(row.id)) patch(row.id, { couverture: best.couverture, isbn: best.isbn || '' });
      });
      return;
    }
    case 'ignore': S.ignored.push(t.dataset.key); store.set('ignored', S.ignored); render(); call('ignore', [t.dataset.key]).catch(() => {}); return;
    /* v4.3 */
    case 'scanmenu': return openScanMenu();
    case 'sinv': return swapTo(openInventory);
    case 'sshop': return swapTo(openShop);
    case 'valise': S.tab = 'valise'; S.vq = ''; window.scrollTo(0, 0); return render();
    case 'vclose': S.tab = 'lib'; window.scrollTo(0, 0); return render();
    case 'vdest': S.valise.dest = v; saveValise(); return render();
    case 'vtog': { const V = S.valise, i = V.ids.indexOf(id); if (i < 0) V.ids.push(id); else V.ids.splice(i, 1); saveValise(); return render(); }
    case 'vunpack': return unpack();
    case 'settings': if (S.tab !== 'settings') S.prevTab = S.tab; S.tab = 'settings'; window.scrollTo(0, 0); BK.confirm = null; if (BK.list == null) loadBackups(); return render();
    case 'setclose': S.tab = S.prevTab && S.prevTab !== 'settings' ? S.prevTab : 'bilan'; window.scrollTo(0, 0); return render();
    case 'deflieu': S.lieuDefault = v; store.set('lieuDef', v); return render();
    case 'offsync': warmCovers(true); toast('Enregistrement des couvertures en cours…'); return;
    case 'export': return exportBooks(v);
    case 'serstat': { const inf = Object.assign({}, sInfo(serKey)); inf.s = inf.s === v ? '' : v; setSeries(serKey, inf); return drawSeries(); }
    case 'idel': INV.items.splice(+v, 1); if (!INV.items.length) { INV = null; saveInv(); return closeSheet(); } saveInv(); return drawInvReview();
    case 'imove': {
      const it = INV.items[+v], x = it && byId(it.haveId); if (!x) return;
      const f = x.statut === 'wishlist' ? { statut: 'possede', lieu: INV.lieu, emplacement: INV.emp || '', ajoute_le: today() } : { lieu: INV.lieu, emplacement: INV.emp || '' };
      if (!x.isbn) f.isbn = it.isbn;
      patch(x.id, f); return drawInvReview();
    }
    case 'iscan': return swapTo(openInventory);
    case 'iadd': return invAdd();
    case 'iclear': INV = null; saveInv(); return closeSheet();
    case 'popen': pastOpen = pastOpen === id ? null : id; drawPast(); const m = $('#p-m'); if (m) m.focus(); return;
    case 'padd': {
      const m = $('#p-m').value, y = $('#p-y').value.trim(), f = m || (/^\d{4}$/.test(y) ? y : '');
      if (!f) { toast('Indique un mois ou une année.'); return; }
      const x = byId(id), rs = reads(x).filter(r => !(r.e === 'lu' && !r.f && !r.d)); rs.push({ d: '', f, e: 'lu' });
      patch(x.id, readsPatch(rs)); pastOpen = null; toast('« ' + x.titre + ' » : lu ' + fmtDate(f)); drawPast(); return;
    }
  }
});
document.addEventListener('input', e => {
  if (e.target.id === 'q') { S.q = e.target.value; updateSearch(); }
  if (e.target.id === 'pile-q') { PQ = e.target.value; const l = $('#pilesug'); if (l) l.innerHTML = pileSugHTML(pileSuggest(PQ)); }
  if (e.target.id === 'imp-t' && IMP) { IMP.text = e.target.value; clearTimeout(IMP.h); IMP.h = setTimeout(() => { const pos = e.target.selectionStart; drawImport(); const t = $('#imp-t'); if (t) { t.focus(); t.setSelectionRange(pos, pos); } }, 500); }
  if (e.target.id === 'tg-q' && TG) { TG.q = e.target.value; const l = $('#tglist'); if (l) l.innerHTML = pickRows(); }
  if (e.target.id === 'tg-name' && TG) TG.name = e.target.value;
  if (e.target.id === 'vq') { S.vq = e.target.value; const l = $('#vlist'); if (l) l.innerHTML = vlistHTML(); }
  if (e.target.id === 'p-q') { pastQ = e.target.value; const pos = e.target.selectionStart; drawPast(); const i = $('#p-q'); i.focus(); i.setSelectionRange(pos, pos); }
});
document.addEventListener('change', async e => {
  const t = e.target, b = ficheId && byId(ficheId);
  if (S.guest && !['sort', 'year', 'link'].includes(t.id)) return;
  if (t.id === 'sort') { S.sort = t.value; store.set('sort', S.sort); return render(); }
  if (t.id === 'imp-l' && IMP) { IMP.lieu = t.value; return; }
  if (t.id === 'imp-ty' && IMP) { IMP.type = t.value; return; }
  if (t.id === 'year') { S.year = t.value; return render(); }
  if (b && t.id === 'f-lieu') return patch(b.id, { lieu: t.value }, 'Rangé à ' + t.value);
  if (b && t.id === 'f-type') return patch(b.id, { type: t.value });
  if (b && t.id === 'f-emp') return patch(b.id, { emplacement: t.value.trim() });
  if (b && t.id === 'f-ed') return patch(b.id, { edition: t.value });
  if (t.id === 'ser-n') { const inf = Object.assign({}, sInfo(serKey)); inf.n = Math.max(0, Math.min(999, parseInt(t.value, 10) || 0)); setSeries(serKey, inf); return drawSeries(); }
  if (t.dataset.inv != null && INV) { const it = INV.items[+t.dataset.inv]; if (it) { it[t.dataset.f] = t.value.trim(); saveInv(); } return; }
  if (t.id === 'inv-emp' && INV) { INV.emp = t.value.trim(); saveInv(); return; }
  if (b && t.id === 'phrase') return patch(b.id, { phrase: t.value.trim() });
  if (b && t.id === 'al-mor') return patch(b.id, { morceaux: t.value.trim() });
  if (b && t.id === 'al-gen') return patch(b.id, { genre: t.value.trim() });
  if (b && t.id === 'al-an') return patch(b.id, { annee: t.value.replace(/\D/g, '').slice(0, 4) });
  if (b && t.id === 'al-fmt') return patch(b.id, { format: t.value });
  if (b && t.dataset.ri != null) { const rs = reads(b), r = rs[+t.dataset.ri]; r[t.dataset.rf] = t.value; return setReads(b, rs); }
  if (t.id === 'a-scan' && t.files[0]) {
    addS.msg = 'Lecture du code-barres…'; drawAdd();
    try {
      const code = await readBarcode(t.files[0]);
      if (!code) { addS.msg = 'Code-barres illisible. Reprends la photo de plus près, bien à plat.'; return drawAdd(); }
      const have = S.books.find(x => x.isbn === code);
      if (have) { addS.msg = 'Tu l\'as déjà : « ' + have.titre + (have.tome ? ' ' + have.tome : '') + ' »' + (have.statut === 'wishlist' ? ', dans tes envies.' : have.lieu ? ', à ' + have.lieu + '.' : '.'); addS.res = []; return drawAdd(); }
      addS.q = code; await runAddSearch();
      if (addS.res.length === 1) { const r = Object.assign({}, addS.res[0], splitTome(addS.res[0].titre), { isbn: code }); addS.pick = r; drawAdd(); }
      else addS.res.forEach(r => r.isbn = r.isbn || code);
    } catch (err) { addS.msg = 'Image illisible.'; drawAdd(); }
  }
  if (t.id === 'd-file' && t.files[0]) { const f = t.files[0]; t.value = ''; return dedFile(f); }
  if (t.id === 'c-file' && t.files[0]) { const f = t.files[0], x = byId(covS.id); t.value = ''; return scanFor(x, { file: f }); }
  if (t.id === 't-file' && t.files[0]) { const f = t.files[0]; t.value = ''; return triScan(f); }
});
document.addEventListener('submit', e => {
  e.preventDefault();
  if (e.target.id === 'alform') { ALA.q = $('#al-q').value; runAlbumSearch(); }
  if (e.target.id === 'almform') { const t = $('#alm-t').value.trim(); if (t) albumPick({ titre: t, auteur: $('#alm-a').value.trim(), annee: '', genre: '', couverture: '' }); }
  if (e.target.id === 'aform') { addS.q = $('#a-q').value; runAddSearch(); }
  if (e.target.id === 'cform') { covS.q = $('#c-q').value; runCoverSearch(); }
  if (e.target.id === 'goalform') { const n = parseInt($('#goal-n').value, 10); if (n > 0) goalSet(n); }
  if (e.target.id === 'tgform') { const n = $('#tg-new').value.trim().replace(/[,;]/g, ' ').replace(/\s+/g, ' '); if (n) openPick({ name: n, orig: allTags(S.books).some(x => norm(x.t) === norm(n)) ? n : null }); }
  if (e.target.id === 'ftform') { const n = $('#ft-new').value.trim().replace(/[,;]/g, ' ').replace(/\s+/g, ' '), id = $('#ftp').dataset.id; if (n) { const ex = allTags(S.books).find(x => norm(x.t) === norm(n)); ficheTagToggle(id, ex ? ex.t : n, true); } }
});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.cfg) refresh(); });

/* ================= Démarrage ================= */
const c = readConnect(location.hash);
if (c && c.guest && S.cfg && !S.cfg.guest) { history.replaceState(null, '', location.pathname); setTimeout(() => toast('C\'est ton lien visiteur : ouvre-le dans une fenêtre privée pour voir ce que voit ton invité.'), 800); }
else if (c) { history.replaceState(null, '', location.pathname); S.cfg = c; store.set('cfg', c); S.books = []; S.albums = []; }
S.guest = !!(S.cfg && S.cfg.guest); document.body.classList.toggle('guest', S.guest);
render();
if (S.cfg) refresh();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
if (window.Scan) Scan.back = goBack;
if (window.Isbn) Isbn.back = goBack;
window.__bib = { S, VERSION, covState, findCovers, scoreCand, dedOf, noteObj, vitrine, tagsOf, parseAchat, fmtAchat, records, suggestions, parseImport, starsOf, pileList, notePending, listens, albumList, searchAlbums };
})();
