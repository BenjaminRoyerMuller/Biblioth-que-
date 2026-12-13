/* Lecteur de codes-barres en direct (v4.3) — tout se passe sur le téléphone.
   Safari sur iPhone n'a pas de détecteur de codes-barres intégré : on décode nous-mêmes les images de la caméra.
   L'appli décide quoi faire de chaque code (inventaire en rafale, mode librairie) via les fonctions passées à open(). */
(() => {
'use strict';

/* ================= Décodage EAN-13 ================= */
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

/* ================= Interface ================= */
const ICON = {
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  bolt: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>'
};
const svg = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;
let U = null;

function open(opts) {
  close(true);
  U = { opts: opts || {}, stream: null, raf: 0, last: 0, cand: '', candAt: 0, seen: {}, paused: false, busy: false, audio: null };
  // Le son doit être préparé pendant le toucher qui ouvre le lecteur (règle de Safari).
  try { const AC = window.AudioContext || window.webkitAudioContext; if (AC) { U.audio = new AC(); U.audio.resume && U.audio.resume(); } } catch (e) {}
  const el = document.createElement('div'); el.className = 'scan isbn'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
  el.innerHTML = `<div class="scan-top"><button class="scan-ic" data-i="close" aria-label="Fermer">${svg('x')}</button>
      <div class="scan-ttl"><b></b><span></span></div><span class="scan-ic-slot" style="width:44px"></span></div>
    <div class="scan-stage"><video playsinline muted autoplay></video><div class="isbn-aim"><i></i></div></div>
    <p class="scan-hint"></p>
    <div class="isbn-panel"></div>`;
  document.body.appendChild(el); document.body.style.overflow = 'hidden';
  U.el = el; U.video = el.querySelector('video'); U.aim = el.querySelector('.isbn-aim');
  U.c = document.createElement('canvas'); U.x = U.c.getContext('2d', { willReadFrequently: true });
  title(opts.title || 'Scanner', opts.subtitle || '');
  el.addEventListener('click', onClick);
  history.pushState({ o: 'isbn' }, '');
  start();
}
function close(silent) {
  if (!U) return;
  stop();
  try { U.audio && U.audio.close(); } catch (e) {}
  const f = U.opts.onClose;
  U.el.remove(); document.body.style.overflow = '';
  const fromPop = silent === 'pop'; U = null;
  if (!fromPop && silent !== true && history.state && history.state.o === 'isbn') (window.Isbn.back || (() => history.back()))();
  if (silent !== true && f) f();
}
function title(t, s) {
  if (!U) return;
  U.el.querySelector('.scan-ttl b').textContent = t || '';
  U.el.querySelector('.scan-ttl span').textContent = s || '';
}
function hint(t) { if (U) U.el.querySelector('.scan-hint').textContent = t || ''; }
function panel(html) { if (U) U.el.querySelector('.isbn-panel').innerHTML = html; }
function pause(p) { if (U) { U.paused = !!p; U.el.classList.toggle('paused', U.paused); } }

async function start() {
  hint('Vise le code-barres au dos du livre, à 10 ou 15 cm.');
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return noCam();
  try {
    U.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
  } catch (e) { return noCam(); }
  if (!U) { return; }
  U.video.srcObject = U.stream;
  try { await U.video.play(); } catch (e) {}
  const track = U.stream.getVideoTracks()[0], caps = track && track.getCapabilities ? track.getCapabilities() : {};
  if (caps.torch) U.el.querySelector('.scan-ic-slot').outerHTML = `<button class="scan-ic" data-i="torch" aria-label="Lampe">${svg('bolt')}</button>`;
  if ('BarcodeDetector' in window) { try { U.det = new BarcodeDetector({ formats: ['ean_13'] }); } catch (e) {} }
  loop();
}
function noCam() {
  if (!U) return;
  U.el.classList.add('nocam');
  hint('La caméra n\'est pas disponible. Autorise-la dans Réglages > Safari > Caméra, ou prends le code-barres en photo.');
  U.el.querySelector('.scan-stage').insertAdjacentHTML('beforeend', `<label class="scan-big isbn-photo">Prendre une photo<input type="file" accept="image/*" capture="environment" hidden></label>`);
  U.el.querySelector('.isbn-photo input').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f || !U) return;
    const code = U.opts.readFile ? await U.opts.readFile(f) : null;
    if (code) found(code); else hint('Code-barres illisible. Reprends la photo de plus près, bien à plat.');
  });
}
function stop() {
  if (U && U.stream) { U.stream.getTracks().forEach(t => t.stop()); U.stream = null; }
  if (U) cancelAnimationFrame(U.raf);
}

/* Une image toutes les 120 ms environ : on lit la bande centrale, là où est le viseur. */
function loop() {
  if (!U) return;
  U.raf = requestAnimationFrame(loop);
  const now = performance.now();
  if (U.busy || U.paused || now - U.last < 120) return;
  const v = U.video, vw = v.videoWidth, vh = v.videoHeight;
  if (!vw || !vh) return;
  U.last = now; U.busy = true;
  // Zone lue : 86 % de la largeur, 46 % de la hauteur, au centre (le viseur affiché couvre la même zone).
  const sw = vw * 0.86, sh = vh * 0.46, sx = (vw - sw) / 2, sy = (vh - sh) / 2;
  const k = Math.min(1, 1000 / sw), w = Math.round(sw * k), h = Math.round(sh * k);
  if (U.c.width !== w || U.c.height !== h) { U.c.width = w; U.c.height = h; }
  U.x.drawImage(v, sx, sy, sw, sh, 0, 0, w, h);
  const done = code => { if (U) { U.busy = false; if (code) seen(code); } };
  if (U.det) {
    U.det.detect(U.c).then(r => done(r[0] && r[0].rawValue)).catch(() => { U.det = null; done(null); });
    return;
  }
  try {
    const d = U.x.getImageData(0, 0, w, h).data, g = new Uint8ClampedArray(w * h);
    for (let i = 0; i < w * h; i++) g[i] = (d[i * 4] * 299 + d[i * 4 + 1] * 587 + d[i * 4 + 2] * 114) / 1000;
    done(eanDecode(g, w, h));
  } catch (e) { done(null); }
}

/* Un code n'est retenu que s'il est lu deux fois de suite (évite les erreurs de lecture). */
function seen(code) {
  const now = performance.now();
  if (code !== U.cand || now - U.candAt > 1500) { U.cand = code; U.candAt = now; return; }
  U.cand = '';
  if (U.seen[code] && now - U.seen[code] < 4000) return; // le même livre encore dans le viseur
  U.seen[code] = now;
  found(code);
}
function found(code) {
  if (!/^97[89]\d{10}$/.test(code)) { hint('Ce code-barres n\'est pas celui d\'un livre (cherche celui qui commence par 978).'); return; }
  beep(); U.el.classList.remove('hit'); void U.el.offsetWidth; U.el.classList.add('hit');
  if (navigator.vibrate) try { navigator.vibrate(30); } catch (e) {}
  U.opts.onCode && U.opts.onCode(code);
}
function beep(low) {
  const a = U && U.audio; if (!a) return;
  try {
    const o = a.createOscillator(), g = a.createGain();
    o.type = 'sine'; o.frequency.value = low ? 520 : 1320; o.connect(g); g.connect(a.destination);
    const t = a.currentTime; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    o.start(t); o.stop(t + 0.13);
  } catch (e) {}
}

function onClick(e) {
  const t = e.target.closest('[data-i]');
  if (t) {
    if (t.dataset.i === 'close') return close();
    if (t.dataset.i === 'torch' && U.stream) {
      U.torch = !U.torch; t.classList.toggle('on', U.torch);
      try { U.stream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: U.torch }] }); } catch (err) {}
    }
    return;
  }
  const a = e.target.closest('[data-p]');
  if (a && U.opts.onAction) U.opts.onAction(a.dataset.p, a);
}

window.Isbn = { open, close, isOpen: () => !!U, title, hint, panel, pause, beep: low => beep(low), decode: eanDecode, back: null,
  /* pour les tests : envoyer un code comme s'il venait de la caméra */ _found: c => U && found(c) };
})();
