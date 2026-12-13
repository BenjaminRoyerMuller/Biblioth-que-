/* Ma bibliothèque v4 — appli web, données dans le Google Sheet via Apps Script. */
(() => {
'use strict';
const VERSION = '4.1.0';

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
  online: true, loaded: false
};
const tints = store.get('tints', {});
const byId = id => S.books.find(b => b.id === id);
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
function save() { store.set('books', S.books); store.set('queue', S.queue); }
function enqueue(a, args) { S.queue.push({ a, args }); save(); flush(); }
let flushing = false, retry = null;
async function flush() {
  if (flushing || !S.queue.length) { syncBadge(); return; }
  flushing = true; clearTimeout(retry);
  try {
    while (S.queue.length) {
      const op = S.queue[0];
      try { await call(op.a, op.args); }
      catch (e) {
        if (e.server && /introuvable/i.test(e.message)) { /* livre déjà supprimé ailleurs : on oublie */ }
        else if (e.server && /Clé/.test(e.message)) { badKey(); break; }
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
    S.books = (d.books || []).map(fixTome); S.ignored = d.ignored || []; S.online = true; S.loaded = true;
    store.set('books', S.books); store.set('ignored', S.ignored);
    render();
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
  enqueue('update', [id, f]);
  render(); refreshFiche();
  if (undoLabel) toast(undoLabel, () => patch(id, before));
}
function addLocal(b) {
  const row = Object.assign({ id: uid(), titre: '', tome: '', auteur: '', type: 'BD', lieu: '', statut: 'possede', couverture: '', ajoute_le: today(),
    note: '', isbn: '', verifie: 'oui', lecture: '', etoiles: '', lectures: '', phrase: '', achat: '' }, b);
  S.books.push(row); enqueue('add', [row]); render();
  return row;
}
function removeLocal(id) {
  const b = byId(id); if (!b) return;
  S.books = S.books.filter(x => x !== b); enqueue('remove', [id]);
  closeFiche(); render();
  toast('« ' + b.titre + ' » supprimé', () => { S.books.push(b); enqueue('restore', [b]); render(); });
}

/* ================= Couvertures ================= */
function coverHTML(b, extra) {
  const inner = okCover(b.couverture)
    ? `<img src="${esc(b.couverture)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
    : `<div class="face" style="background:${hashColor(b.titre)}"><span>${esc(b.titre)}</span>${b.tome ? `<small>${/^\d/.test(b.tome) ? 'Tome ' : ''}${esc(b.tome)}</small>` : '<small>' + esc((b.auteur || '').split(',')[0]) + '</small>'}</div>`;
  return `<div class="cov">${inner}${extra || ''}</div>`;
}
function bookHTML(b, opts) {
  opts = opts || {};
  const extra = (opts.count > 1 ? `<span class="badge">${opts.count}</span>` : '') + (current(b) && !opts.noRibbon ? '<span class="ribbon" title="En cours"></span>' : '');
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
function holes() {
  return groupsOf(owned()).filter(g => g.books.length > 0).map(g => {
    const nums = g.books.map(b => tomeNum(b.tome)).filter(n => n != null);
    const miss = missing(nums);
    return miss.length ? { g, miss } : null;
  }).filter(Boolean);
}
function nextTomes() {
  const all = S.books, out = [];
  groupsOf(all).forEach(g => {
    const nums = g.books.map(b => tomeNum(b.tome)).filter(n => n != null);
    if (!nums.length || !g.books.some(b => b.statut !== 'wishlist')) return;
    const n = Math.max(...nums) + 1, key = skey(g.first) + '#' + n;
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
  ({ lib: renderLib, journal: renderJournal, envies: renderEnvies, bilan: renderBilan, covers: renderCovers })[S.tab]();
  syncBadge();
}
const header = (title, right) => `<div class="top"><h1>${title}</h1>${right || ''}</div>`;

/* ---------- Bibliothèque ---------- */
function renderLib() {
  const mine = owned();
  const reading = mine.filter(current).sort((a, b) => (current(b).d || '').localeCompare(current(a).d || ''));
  const counts = {}; mine.forEach(b => counts[b.lieu || '?'] = (counts[b.lieu || '?'] || 0) + 1);
  let list = mine.filter(b => S.lieu === 'Tous' || b.lieu === S.lieu);
  const q = norm(S.q);
  if (q) list = mine.filter(b => norm([b.titre, b.auteur, b.tome, b.type, b.lieu].join(' ')).includes(q));
  const lev = counts.Levallois || 0;
  app.innerHTML = header('Bibliothèque', `<button class="round" data-act="search" aria-label="Rechercher"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg></button>`) +
    `<p class="sub">${mine.length} livre${mine.length > 1 ? 's' : ''}${lev ? `, dont ${lev} à Levallois` : ''} <span id="sync" class="sync"></span></p>` +
    (!q && !S.searching ? nudgeHTML() : '') +
    (S.searching ? `<div class="tools"><label class="search"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input id="q" type="search" placeholder="Titre, auteur, série…" value="${esc(S.q)}" autocomplete="off" aria-label="Rechercher"></label><button class="btn alt" data-act="search">OK</button></div>` : '') +
    (!q && reading.length ? `<div class="now">${reading.map(b => {
      const r = current(b), n = r.d ? daysBetween(r.d, today()) : null;
      return `<div class="nowi">${bookHTML(b, { noRibbon: true })}<div style="flex:1;min-width:0;padding-bottom:4px"><span class="since">${n == null ? 'En cours' : n === 0 ? 'Commencé aujourd\'hui' : 'En cours depuis ' + n + ' jour' + (n > 1 ? 's' : '')}</span><b>${esc(b.titre)}${b.tome ? ', tome ' + esc(b.tome) : ''}</b><span class="au">${esc(b.auteur)}</span></div></div>`;
    }).join('')}</div>` : '') +
    (!q ? `<div class="places" role="tablist">${['Tous', ...lieux()].map(l => `<button data-act="lieu" data-v="${esc(l)}" class="${S.lieu === l ? 'on' : ''}">${esc(l)}<span>${l === 'Tous' ? mine.length : counts[l] || 0}</span></button>`).join('')}</div>
      <div class="tools"><select id="sort" aria-label="Trier"><option value="titre">Tri par titre</option><option value="auteur">Tri par auteur</option><option value="ajout">Derniers ajoutés</option><option value="lu">Derniers lus</option></select></div>` : `<p class="hint" style="margin-top:14px">${list.length} résultat${list.length > 1 ? 's' : ''}</p>`) +
    `<div id="shelf"></div>`;
  const sel = $('#sort'); if (sel) sel.value = S.sort;
  drawShelf(list, !!q);
  if (S.searching) { const i = $('#q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
}
function sorted(gs) {
  const by = { titre: g => norm(g.first.titre), auteur: g => norm(g.first.auteur) + norm(g.first.titre) };
  if (S.sort === 'ajout') return gs.sort((a, b) => Math.max(...b.books.map(x => +new Date(x.ajoute_le || 0))) - Math.max(...a.books.map(x => +new Date(x.ajoute_le || 0))));
  if (S.sort === 'lu') return gs.sort((a, b) => (b.books.map(lastFinish).sort().pop() || '').localeCompare(a.books.map(lastFinish).sort().pop() || '') || by.titre(a).localeCompare(by.titre(b)));
  const f = by[S.sort] || by.titre; return gs.sort((a, b) => f(a).localeCompare(f(b), 'fr'));
}
function drawShelf(list, flat) {
  const el = $('#shelf'); if (!el) return;
  if (!list.length) { el.innerHTML = `<div class="empty"><b>${S.q ? 'Rien trouvé' : 'Étagère vide'}</b>${S.q ? 'Essaie un autre mot, ou ajoute ce livre avec le bouton +.' : 'Ajoute un livre avec le bouton +.'}</div>`; return; }
  if (flat) { el.innerHTML = `<div class="grid">${list.map(b => bookHTML(b)).join('')}</div>`; return; }
  const gs = sorted(groupsOf(list));
  const w = Math.min(window.innerWidth, 1100) - 56, min = window.innerWidth >= 700 ? 112 : 66, gap = 14;
  const cols = Math.max(3, Math.floor((w + gap) / (min + gap)));
  let html = '<div class="shelf">';
  for (let i = 0; i < gs.length; i += cols) {
    html += `<div class="row" style="grid-template-columns:repeat(${cols},minmax(0,1fr))">` +
      gs.slice(i, i + cols).map(g => bookHTML(g.books.find(current) || g.first, { count: g.books.length, act: g.books.length > 1 ? 'series' : 'open', key: g.key })).join('') +
      '</div><div class="plank"></div>';
  }
  el.innerHTML = html + '</div>';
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
    `<div class="stat3"><div><b>${fin.length}</b><span>fini${fin.length > 1 ? 's' : ''} ce mois</span></div><div><b>${daysRead}</b><span>jour${daysRead > 1 ? 's' : ''} de lecture</span></div><div><b>${fy.length}</b><span>fini${fy.length > 1 ? 's' : ''} en ${y}</span></div></div>` +
    (fin.length ? `<h2>Finis en ${MOIS[mo - 1]}</h2><div class="grid">${fin.map(x => bookHTML(x.b)).join('')}</div>` : '') +
    (approx ? `<p class="hint" style="margin-top:12px">Plus ${approx} lecture${approx > 1 ? 's' : ''} datée${approx > 1 ? 's' : ''} au mois seulement.</p>` : '') +
    `<h2>Lectures passées</h2><p class="hint">Ajoute ce que tu as lu avant l'appli, même avec une date approximative. Les stats en tiendront compte.</p><div class="btns" style="padding:0 20px"><button class="btn alt" data-act="past">Ajouter des lectures passées</button></div>`;
}

/* ---------- Envies ---------- */
function renderEnvies() {
  const w = wishes().sort((a, b) => (b.ajoute_le || '').localeCompare(a.ajoute_le || ''));
  const sug = nextTomes().slice(0, 12);
  app.innerHTML = header('Envies', '<span id="sync" class="sync"></span>') + `<p class="sub">${w.length} livre${w.length > 1 ? 's' : ''} sur ta liste</p>` +
    (w.length ? `<div class="grid">${w.map(b => bookHTML(b)).join('')}</div>` : `<div class="empty"><b>Aucune envie pour l'instant</b>Touche + puis « Je le veux » pour noter un livre à acheter.</div>`) +
    (sug.length ? `<h2>Tomes suivants de tes séries</h2><div class="list" style="padding:0 20px">${sug.map(s => `<div class="li">${coverHTML(s.g.first)}<div><b>${esc(s.g.first.titre)}, tome ${s.n}</b><small>Tu as jusqu'au tome ${s.n - 1}</small></div><button class="btn alt" style="min-height:40px;padding:0 12px" data-act="wishnext" data-key="${esc(s.key)}">Ajouter</button><button class="round" data-act="ignore" data-key="${esc(s.key)}" aria-label="Ignorer"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`).join('')}</div><p class="hint" style="margin-top:8px">Certaines séries sont peut-être terminées : touche la croix pour ne plus les voir.</p>` : '');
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
  app.innerHTML = header('Bilan', `<select id="year" aria-label="Année" style="width:auto;min-height:44px">${[...years].sort().reverse().map(v => `<option${v === y ? ' selected' : ''}>${v}</option>`).join('')}</select>`) +
    `<div class="stat3"><div><b>${fy.length}</b><span>livre${fy.length > 1 ? 's' : ''} fini${fy.length > 1 ? 's' : ''} en ${y}</span></div><div><b>${mine.length ? Math.round(read / mine.length * 100) : 0} %</b><span>de ta collection lue</span></div><div><b>${enc}</b><span>en cours</span></div></div>` +
    `<h2>L'étagère de ${y}</h2>` + (yearBooks.length ? `<div class="yearshelf">${yearBooks.map(x => `<button class="spine" data-act="open" data-id="${esc(x.b.id)}" style="height:${150 + (x.b.titre.length % 5) * 14}px;background:${tints[(x.b.couverture || '').slice(0, 120) + (x.b.couverture || '').length] || hashColor(x.b.titre)};border:0" aria-label="${esc(x.b.titre)}"><span>${esc(x.b.titre)}</span></button>`).join('')}</div><div class="plank" style="margin:0 20px"></div>` : `<p class="hint">Les livres que tu finis en ${y} viendront se ranger ici, dans l'ordre de lecture.</p>`) +
    `<h2>Mois par mois</h2><div class="bars">${byMonth.map((n, i) => `<div class="bar${i === curM ? ' cur' : ''}"><span>${MOISC[i]}</span><i style="width:${n / mx * 100}%;${n ? '' : 'opacity:.2'}"></i><em>${n || ''}</em></div>`).join('')}</div>` +
    `<h2>Où sont tes livres</h2><div class="split">${Object.entries(lieuC).map(([l, n]) => `<i style="width:${n / mine.length * 100}%;background:${lcol[l] || 'var(--faint)'}"></i>`).join('')}</div><div class="legend">${Object.entries(lieuC).map(([l, n]) => `<span><b>${n}</b> ${esc(l)}</span>`).join('')}</div>` +
    (top.length ? `<h2>Tes auteurs</h2><div class="bars">${top.map(([a, n]) => `<div class="bar" style="grid-template-columns:minmax(0,9em) minmax(0,1fr) 2em"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(a)}</span><i style="width:${n / tmx * 100}%;background:var(--ink)"></i><em>${n}</em></div>`).join('')}</div>` : '') +
    (hs.length ? `<h2>Séries à compléter</h2><div class="holes list">${hs.map(h => `<button class="li" data-act="series" data-key="${esc(h.g.key)}">${coverHTML(h.g.first)}<div><b>${esc(h.g.first.titre)}</b><small>Il manque le${h.miss.length > 1 ? 's tomes' : ' tome'} ${h.miss.join(', ')}</small></div></button>`).join('')}</div>` : '');
}

/* ---------- Accueil (connexion) ---------- */
function renderWelcome() {
  $('#tabs').hidden = true;
  app.innerHTML = `<div class="welcome"><h1>Ma bibliothèque</h1><p>Pour relier l'appli à ton Google Sheet, ouvre le lien de connexion affiché par Apps Script (fonction <b>lienDeConnexion</b>). Tu peux aussi le coller ici.</p>
    <label for="link">Lien de connexion</label><input id="link" type="text" placeholder="https://…#connexion=…" autocomplete="off">
    <div class="btns"><button class="btn" data-act="connect">Se connecter</button></div><p class="msg" id="wmsg"></p></div>`;
}
function readConnect(s) {
  const m = String(s || '').match(/connexion=([A-Za-z0-9_\-=]+)/); if (!m) return null;
  try {
    const raw = atob(m[1].replace(/-/g, '+').replace(/_/g, '/'));
    const i = raw.lastIndexOf('|'); if (i < 0) return null;
    const url = raw.slice(0, i), key = raw.slice(i + 1);
    return /^https:\/\/script\.google(usercontent)?\.com\//.test(url) && key ? { url, key } : null;
  } catch (e) { return null; }
}
function connect(cfg) {
  S.cfg = cfg; store.set('cfg', cfg); S.loaded = false; S.books = []; render(); refresh();
}
function badKey() {
  toast('Ta clé n\'est plus valable : rouvre le lien de connexion.');
}

/* ================= Fiche d'un livre ================= */
let ficheId = null, ficheBack = false;
function openFiche(id, src) {
  const b = byId(id); if (!b) return;
  const go = () => { ficheId = id; ficheBack = false; drawFiche(); };
  const cov = src && src.querySelector('.cov');
  history.pushState({ o: 'fiche' }, '');
  if (document.startViewTransition && cov && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    cov.style.viewTransitionName = 'bk';
    const t = document.startViewTransition(() => { cov.style.viewTransitionName = ''; go(); const c = document.querySelector('.fiche .flip .cov'); if (c) c.style.viewTransitionName = 'bk'; });
    t.finished.finally(() => { const c = document.querySelector('.fiche .flip .cov'); if (c) c.style.viewTransitionName = ''; });
  } else go();
}
function closeFiche(fromPop) {
  const f = $('.fiche'); if (!f) return;
  ficheId = null; f.remove(); document.body.style.overflow = '';
  if (!fromPop && history.state && history.state.o === 'fiche') goBack();
}
function refreshFiche() { if (ficheId && $('.fiche')) drawFiche(true); }
function drawFiche(keepScroll) {
  const b = byId(ficheId); if (!b) return closeFiche();
  let f = $('.fiche'), top = f ? f.scrollTop : 0;
  if (!f) { f = document.createElement('div'); f.className = 'fiche'; document.body.appendChild(f); document.body.style.overflow = 'hidden'; }
  const rs = reads(b), cur = current(b), wish = b.statut === 'wishlist', n = +b.etoiles || 0;
  const fin = rs.filter(r => r.e === 'lu');
  const meta = [b.tome ? 'Tome ' + b.tome : '', b.auteur, wish ? 'dans tes envies' : b.lieu ? 'à ' + b.lieu : ''].filter(Boolean).join(' · ');
  const dosDates = rs.length ? rs.map(r => r.e === 'encours' ? 'Commencé ' + (r.d ? 'le ' + fmtDate(r.d) : '') : r.e === 'lu' ? 'Lu ' + (r.f ? (r.f.length === 10 ? 'le ' : '') + fmtDate(r.f) : '') : 'Abandonné').join('<br>') : 'Pas encore lu';
  const primary = wish ? `<button class="btn" data-act="bought">Je l'ai acheté</button>`
    : cur ? `<button class="btn" data-act="finish">J'ai fini</button><button class="btn alt" data-act="drop">Abandonner</button>`
    : `<button class="btn" data-act="start">${fin.length ? 'Relire' : 'Je commence'}</button>${fin.length ? '' : '<button class="btn alt" data-act="readpast">Déjà lu</button>'}`;
  f.innerHTML = `<div class="in">
    <div class="fbar"><button class="back" data-act="close"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>${wish ? 'Envies' : 'Retour'}</button>
    <button class="round" data-act="edit" aria-label="Modifier le titre, l'auteur ou le tome"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg></button></div>
    <button class="flip${ficheBack ? ' back' : ''}" data-act="flip" aria-label="Retourner le livre"><div class="inner">${coverHTML(b)}
      <div class="dos"><div class="d">${dosDates}${b.achat ? '<br>Acheté ' + esc(b.achat) : ''}</div>${b.phrase ? `<q>${esc(b.phrase)}</q>` : '<div class="d">Écris ta phrase sur ce livre plus bas : elle s\'affichera ici.</div>'}<div class="e">${n ? '★'.repeat(n) : ''}</div></div></div></button>
    <p class="fhint">${ficheBack ? 'Touche pour revenir à la couverture' : 'Touche la couverture pour la retourner'}</p>
    <h1>${esc(b.titre)}</h1><p class="fmeta">${esc(meta)}${cur && cur.d ? ' · commencé ' + (cur.d === today() ? 'aujourd\'hui' : 'le ' + fmtDate(cur.d)) : ''}</p>
    <div class="btns">${primary}</div>
    <div class="stars"><span>Ma note</span><div>${[1, 2, 3, 4, 5].map(i => `<button data-act="star" data-v="${i}" class="${i <= n ? 'on' : ''}" aria-label="${i} sur 5"><svg viewBox="0 0 24 24"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8 6.8 19.6l1-5.8-4.3-4.1 5.9-.8z"/></svg></button>`).join('')}</div></div>
    <label for="phrase">Ma phrase sur ce livre</label><textarea id="phrase" class="voice" rows="2" maxlength="280" placeholder="Ce que j'en retiens, en une phrase">${esc(b.phrase)}</textarea>
    <div class="kv">
      ${wish ? '' : `<div><span>Rangé à</span><select id="f-lieu">${lieux().map(l => `<option${l === b.lieu ? ' selected' : ''}>${esc(l)}</option>`).join('')}${b.lieu ? '' : '<option selected value="">Choisir</option>'}</select></div>`}
      <div><span>Type</span><select id="f-type">${TYPES.concat(TYPES.includes(b.type) ? [] : [b.type]).map(t => `<option${t === b.type ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
      <div><span>Acheté</span><input id="f-achat" type="text" value="${esc(b.achat)}" placeholder="où, quand"></div>
      ${b.isbn && !/^inconnu/.test(b.isbn) ? `<div><span>ISBN</span><span>${esc(b.isbn)}</span></div>` : ''}
    </div>
    ${rs.length ? `<label>Mes lectures</label><div class="reads">${rs.map((r, i) => `<div class="read">
      <div><label for="rd${i}">Début</label><input id="rd${i}" type="date" data-ri="${i}" data-rf="d" value="${r.d && r.d.length === 10 ? r.d : ''}"></div>
      <div>${r.e === 'encours' ? '<label>Fin</label><input type="text" value="en cours" disabled>' : r.e === 'abandon' ? '<label>Fin</label><input type="text" value="abandonné" disabled>'
        : `<label for="rf${i}">Fin</label><input id="rf${i}" type="${r.f && r.f.length === 7 ? 'month' : r.f && r.f.length === 4 ? 'number' : 'date'}" data-ri="${i}" data-rf="f" value="${esc(r.f)}">`}</div>
      <button class="x" data-act="delread" data-v="${i}" aria-label="Supprimer cette lecture">×</button></div>`).join('')}</div>` : ''}
    <div class="btns"><button class="btn line" data-act="cover">Changer la couverture</button>${wish ? '' : '<button class="btn line" data-act="towish">Mettre en envie</button>'}<button class="btn danger" data-act="delete">Supprimer</button></div>
  </div>`;
  if (keepScroll) f.scrollTop = top;
  f.style.setProperty('--tint', tints[(b.couverture || '').slice(0, 120) + (b.couverture || '').length] || shade(hashColor(b.titre)));
  tintOf(b).then(c => { if (ficheId === b.id) { f.style.setProperty('--tint', c); f.style.setProperty('--tintdark', c); document.querySelector('meta[name=theme-color]').content = c; } });
}
function setReads(b, arr, msg) { patch(b.id, readsPatch(arr), msg); }

/* ================= Panneaux ================= */
const sheet = $('#sheet');
function openSheet(html) { sheet.innerHTML = `<div class="panel" role="dialog" aria-modal="true">${html}</div>`; sheet.hidden = false; history.pushState({ o: 'sheet' }, ''); }
function closeSheet(fromPop) { if (sheet.hidden) return; sheet.hidden = true; sheet.innerHTML = ''; if (!fromPop && history.state && history.state.o === 'sheet') goBack(); }
sheet.addEventListener('click', e => { if (e.target === sheet) closeSheet(); });
/* Bouton retour du téléphone : on ferme la couche du dessus, une seule. */
let skipPop = 0;
function goBack() { skipPop++; history.back(); }
window.addEventListener('popstate', () => {
  if (skipPop) { skipPop--; return; }
  if (window.Scan && Scan.isOpen()) return Scan.close('pop');
  if (!sheet.hidden) return closeSheet(true);
  if ($('.tri')) return closeTri(true);
  if ($('.fiche')) closeFiche(true);
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (window.Scan && Scan.isOpen()) Scan.close(); else if (!sheet.hidden) closeSheet(); else if ($('.tri')) closeTri(); else closeFiche(); } });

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
      ${a.statut === 'wishlist' ? '' : `<label>Rangé à</label><div class="seg">${lieux().map(l => `<button data-act="alieu" data-v="${esc(l)}" class="${(a.lieu || S.lieuDefault || 'Strasbourg') === l ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>`}
      ${dup ? `<p class="msg" style="color:var(--warm)">Tu as déjà « ${esc(dup.titre)}${dup.tome ? ' ' + esc(dup.tome) : ''} »${dup.statut === 'wishlist' ? ' dans tes envies' : dup.lieu ? ' à ' + esc(dup.lieu) : ''}.</p>` : ''}
      <div class="btns"><button class="btn alt" data-act="aback">Retour</button><button class="btn" data-act="asave">Ajouter</button></div>`;
    return;
  }
  p.innerHTML = `<h3>Ajouter un livre</h3>
    <div class="seg" style="margin-top:14px"><button data-act="astat" data-v="possede" class="${a.statut === 'possede' ? 'on' : ''}">Je l'ai</button><button data-act="astat" data-v="wishlist" class="${a.statut === 'wishlist' ? 'on' : ''}">Je le veux</button></div>
    <form id="aform" style="display:flex;gap:8px;margin-top:12px"><input id="a-q" type="search" placeholder="Titre, auteur ou ISBN" value="${esc(a.q)}" autocomplete="off" aria-label="Rechercher un livre"><button class="btn" type="submit">Chercher</button></form>
    <div class="btns" style="margin-top:10px"><label class="btn alt file" style="margin:0">Scanner le code-barres<input type="file" accept="image/*" capture="environment" id="a-scan"></label><button class="btn line" data-act="amanual">Sans recherche</button></div>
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
function openSeries(key) {
  const g = groupsOf(S.books).find(x => x.key === key); if (!g) return;
  const own = g.books.filter(b => b.statut !== 'wishlist').length, lus = g.books.filter(isRead).length;
  const miss = missing(g.books.map(b => tomeNum(b.tome)).filter(n => n != null));
  openSheet(`<h3>${esc(g.first.titre)}</h3><p class="msg">${esc(g.first.auteur)}<br>${own} tome${own > 1 ? 's' : ''} possédé${own > 1 ? 's' : ''}, ${lus} lu${lus > 1 ? 's' : ''}${miss.length ? ' · il manque ' + miss.join(', ') : ''}</p>
    <div class="res">${g.books.map(b => bookHTML(b)).join('')}</div>
    <div class="btns"><button class="btn alt" data-act="seradd" data-key="${esc(key)}">Ajouter un tome</button></div>`);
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

/* ================= Code-barres (EAN-13, sans librairie) ================= */
function eanDecode(gray, w, h) {
  const LW = ['3211', '2221', '2122', '1411', '1132', '1231', '1114', '1312', '1213', '3112'].map(s => [...s].map(Number));
  const PAR = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
  const match = (r, rev) => { const t = r[0] + r[1] + r[2] + r[3]; let best = -1, be = 9;
    for (let d = 0; d < 10; d++) { const p = rev ? LW[d].slice().reverse() : LW[d]; let e = 0; for (let k = 0; k < 4; k++) e += Math.abs(r[k] * 7 / t - p[k]); if (e < be) { be = e; best = d; } }
    return be < 1.6 ? [best, be] : null; };
  const decodeRuns = runs => {
    for (let i = 0; i + 59 <= runs.length; i += 2) {
      const R = runs.slice(i, i + 59), W = R.reduce((a, b) => a + b, 0), m = W / 95;
      const g = (a, n) => { for (let k = 0; k < n; k++) if (Math.abs(R[a + k] / m - 1) > .7) return false; return true; };
      if (!g(0, 3) || !g(27, 5) || !g(56, 3)) continue;
      let digits = [], par = '', ok = true;
      for (let k = 0; k < 6 && ok; k++) { const r = R.slice(3 + k * 4, 7 + k * 4), L = match(r, false), G = match(r, true);
        if (!L && !G) ok = false; else if (L && (!G || L[1] <= G[1])) { digits.push(L[0]); par += 'L'; } else { digits.push(G[0]); par += 'G'; } }
      for (let k = 0; k < 6 && ok; k++) { const x = match(R.slice(32 + k * 4, 36 + k * 4), false); if (!x) ok = false; else digits.push(x[0]); }
      if (!ok) continue;
      const first = PAR.indexOf(par); if (first < 0) continue;
      const all = [first].concat(digits); let sum = 0; for (let k = 0; k < 12; k++) sum += all[k] * (k % 2 ? 3 : 1);
      if ((10 - sum % 10) % 10 === all[12]) return all.join('');
    }
    return null;
  };
  const tryLine = vals => {
    const n = vals.length, sorted = Array.from(vals).sort((a, b) => a - b), lo = sorted[Math.floor(n * .05)], hi = sorted[Math.floor(n * .95)];
    if (hi - lo < 40) return null;
    const win = Math.max(8, Math.round(n / 25)), pre = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + vals[i];
    const bits = new Uint8Array(n);
    for (let i = 0; i < n; i++) { const a = Math.max(0, i - win), b = Math.min(n, i + win), loc = (pre[b] - pre[a]) / (b - a); bits[i] = vals[i] < (loc + (lo + hi) / 2) / 2 ? 1 : 0; }
    for (const dir of [1, -1]) {
      const seq = dir === 1 ? bits : bits.slice().reverse(), runs = []; let i = 0;
      while (i < n && !seq[i]) i++;
      while (i < n) { let j = i; while (j < n && seq[j] === seq[i]) j++; runs.push(j - i); i = j; }
      const r = decodeRuns(runs); if (r) return r;
    }
    return null;
  };
  for (const vert of [false, true]) {
    const len = vert ? h : w, other = vert ? w : h;
    for (let s = 0; s < 41; s++) {
      const off = Math.round(other * (0.5 + (s % 2 ? 1 : -1) * Math.ceil(s / 2) * 0.022)); if (off < 0 || off >= other) continue;
      const vals = new Float64Array(len); for (let i = 0; i < len; i++) vals[i] = vert ? gray[i * w + off] : gray[off * w + i];
      const r = tryLine(vals); if (r) return r;
    }
  }
  return null;
}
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
  for (const crop of [1, .6, .4]) { const r = eanDecode(...grayOf(img, crop)); if (r) return r; }
  return null;
}

/* ================= Toast ================= */
let undoFn = null, toastH;
function toast(t, undo) {
  $('#toastT').textContent = t; undoFn = undo || null; $('#undo').hidden = !undo; $('#toast').hidden = false;
  clearTimeout(toastH); toastH = setTimeout(() => { $('#toast').hidden = true; undoFn = null; }, undo ? 6000 : 3000);
}
$('#undo').addEventListener('click', () => { const f = undoFn; $('#toast').hidden = true; undoFn = null; if (f) f(); });

/* ================= Événements ================= */
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act],[data-tab],#add'); if (!t) return;
  if (t.id === 'add') return openAdd();
  if (t.dataset.tab) { S.tab = t.dataset.tab; store.set('tab', S.tab); S.searching = false; S.q = ''; window.scrollTo(0, 0); return render(); }
  const act = t.dataset.act, id = t.dataset.id, v = t.dataset.v, b = id ? byId(id) : ficheId ? byId(ficheId) : null;
  switch (act) {
    case 'open': if (!sheet.hidden) closeSheet(); t.classList.add('pull'); setTimeout(() => t.classList.remove('pull'), 300); return openFiche(id, t);
    case 'series': return openSeries(t.dataset.key);
    case 'search': S.searching = !S.searching; if (!S.searching) S.q = ''; return render();
    case 'lieu': S.lieu = v; store.set('lieu', v); return render();
    case 'month': { const [y, m] = S.ym.split('-').map(Number), d = new Date(y, m - 1 + +v, 1); S.ym = d.getFullYear() + '-' + pad(d.getMonth() + 1); return render(); }
    case 'past': return openPast();
    case 'connect': { const c = readConnect($('#link').value); if (!c) { $('#wmsg').textContent = 'Ce lien ne ressemble pas à un lien de connexion.'; return; } return connect(c); }
    case 'close': return closeFiche();
    case 'flip': ficheBack = !ficheBack; $('.fiche .flip').classList.toggle('back', ficheBack); $('.fiche .fhint').textContent = ficheBack ? 'Touche pour revenir à la couverture' : 'Touche la couverture pour la retourner'; return;
    case 'start': { const rs = reads(b).filter(r => r.d || r.f || r.e !== 'lu' || reads(b).length > 1); rs.push({ d: today(), f: '', e: 'encours' }); return setReads(b, rs.length ? rs : [{ d: today(), f: '', e: 'encours' }], 'Bonne lecture !'); }
    case 'finish': { const rs = reads(b); const r = rs.find(x => x.e === 'encours'); r.e = 'lu'; r.f = today(); return setReads(b, rs, 'Fini ! Pense à le noter.'); }
    case 'drop': { const rs = reads(b); const r = rs.find(x => x.e === 'encours'); r.e = 'abandon'; r.f = today(); return setReads(b, rs, 'Lecture abandonnée'); }
    case 'readpast': { const rs = reads(b); rs.push({ d: '', f: '', e: 'lu' }); setReads(b, rs, 'Noté comme lu. Tu peux préciser la date plus bas.'); return; }
    case 'delread': { const rs = reads(b); rs.splice(+v, 1); return setReads(b, rs, 'Lecture supprimée'); }
    case 'star': { const n = +v === +b.etoiles ? '' : String(v); return patch(b.id, { etoiles: n }); }
    case 'bought': return patch(b.id, { statut: 'possede', lieu: b.lieu || 'Strasbourg', achat: b.achat || MOIS[new Date().getMonth()] + ' ' + new Date().getFullYear(), ajoute_le: today() }, 'Rangé à ' + (b.lieu || 'Strasbourg'));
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
        lieu: addS.statut === 'wishlist' ? '' : addS.lieu || 'Strasbourg', couverture: addS.pick.couverture || '', isbn: addS.pick.isbn || '', verifie: addS.scan ? 'scan' : 'oui' });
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
  if (e.target.id === 'q') { S.q = e.target.value; const pos = e.target.selectionStart; render(); const i = $('#q'); i.setSelectionRange(pos, pos); }
  if (e.target.id === 'p-q') { pastQ = e.target.value; const pos = e.target.selectionStart; drawPast(); const i = $('#p-q'); i.focus(); i.setSelectionRange(pos, pos); }
});
document.addEventListener('change', async e => {
  const t = e.target, b = ficheId && byId(ficheId);
  if (t.id === 'sort') { S.sort = t.value; store.set('sort', S.sort); return render(); }
  if (t.id === 'year') { S.year = t.value; return render(); }
  if (b && t.id === 'f-lieu') return patch(b.id, { lieu: t.value }, 'Rangé à ' + t.value);
  if (b && t.id === 'f-type') return patch(b.id, { type: t.value });
  if (b && t.id === 'f-achat') return patch(b.id, { achat: t.value.trim() });
  if (b && t.id === 'phrase') return patch(b.id, { phrase: t.value.trim() });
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
  if (t.id === 'c-file' && t.files[0]) { const f = t.files[0], x = byId(covS.id); t.value = ''; return scanFor(x, { file: f }); }
  if (t.id === 't-file' && t.files[0]) { const f = t.files[0]; t.value = ''; return triScan(f); }
});
document.addEventListener('submit', e => {
  e.preventDefault();
  if (e.target.id === 'aform') { addS.q = $('#a-q').value; runAddSearch(); }
  if (e.target.id === 'cform') { covS.q = $('#c-q').value; runCoverSearch(); }
});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.cfg) refresh(); });

/* ================= Démarrage ================= */
const c = readConnect(location.hash);
if (c) { history.replaceState(null, '', location.pathname); S.cfg = c; store.set('cfg', c); S.books = []; }
render();
if (S.cfg) refresh();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
if (window.Scan) Scan.back = goBack;
window.__bib = { S, VERSION, covState, findCovers, scoreCand };
})();
