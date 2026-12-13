/* Scanner de couvertures — tout se passe sur le téléphone, sans service externe.
   1. Viseur : la caméra cherche les 4 bords du livre en direct (gradients + transformée de Hough).
   2. Ajustement : les 4 coins se déplacent au doigt, avec une loupe.
   3. Résultat : redressement de la perspective, lumière et couleurs corrigées, netteté. */
(() => {
'use strict';

/* ================= Géométrie ================= */
function solve(A, b) {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
    for (let r = i + 1; r < n; r++) { const f = A[r][i] / A[i][i]; for (let c = i; c < n; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; }
  }
  const x = new Array(n);
  for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c]; x[i] = s / A[i][i]; }
  return x;
}
/* Homographie qui envoie les 4 points src sur les 4 points dst. */
function homography(src, dst) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  return solve(A, b).concat(1);
}
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function quadArea(q) { let s = 0; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s) / 2; }
function convex(q) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
    const z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(z) < 1e-6) return false;
    if (!sign) sign = Math.sign(z); else if (Math.sign(z) !== sign) return false;
  }
  return true;
}
/* Remet les coins dans l'ordre haut-gauche, haut-droit, bas-droit, bas-gauche. */
function order(q) {
  const c = q.reduce((a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4], [0, 0]);
  const s = q.slice().sort((a, b) => Math.atan2(a[1] - c[1], a[0] - c[0]) - Math.atan2(b[1] - c[1], b[0] - c[0]));
  let k = 0, best = Infinity; s.forEach((p, i) => { if (p[0] + p[1] < best) { best = p[0] + p[1]; k = i; } });
  return [0, 1, 2, 3].map(i => s[(k + i) % 4]);
}

/* ================= Détection des 4 bords ================= */
const COS = new Float32Array(180), SIN = new Float32Array(180);
for (let t = 0; t < 180; t++) { COS[t] = Math.cos(t * Math.PI / 180); SIN[t] = Math.sin(t * Math.PI / 180); }
let work = null;
function pixels(src, sw, sh, maxSide) {
  const sc = Math.min(1, maxSide / Math.max(sw, sh)), w = Math.max(8, Math.round(sw * sc)), h = Math.max(8, Math.round(sh * sc));
  if (!work) work = document.createElement('canvas');
  work.width = w; work.height = h;
  const x = work.getContext('2d', { willReadFrequently: true });
  x.drawImage(src, 0, 0, w, h);
  return { d: x.getImageData(0, 0, w, h).data, w, h, sc };
}
function blur3(a, w, h) {
  const t = new Float32Array(a.length), o = new Float32Array(a.length);
  for (let y = 0; y < h; y++) { const r = y * w; for (let x = 0; x < w; x++) t[r + x] = (a[r + Math.max(0, x - 1)] + 2 * a[r + x] + a[r + Math.min(w - 1, x + 1)]) / 4; }
  for (let y = 0; y < h; y++) { const u = Math.max(0, y - 1) * w, d = Math.min(h - 1, y + 1) * w, r = y * w; for (let x = 0; x < w; x++) o[r + x] = (t[u + x] + 2 * t[r + x] + t[d + x]) / 4; }
  return o;
}
/* Renvoie { q: 4 coins en fraction de l'image, score, sure } ou null. */
function detect(src, sw, sh, maxSide) {
  const { d, w, h } = pixels(src, sw, sh, maxSide || 360), n = w * h;
  const ch = [0, 1, 2].map(k => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = d[i * 4 + k]; return blur3(blur3(a, w, h), w, h); });
  const gx = new Float32Array(n), gy = new Float32Array(n), mag = new Float32Array(n);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x; let bx = 0, by = 0, bm = -1;
    for (let k = 0; k < 3; k++) {
      const a = ch[k];
      const sx = a[i - w + 1] + 2 * a[i + 1] + a[i + w + 1] - a[i - w - 1] - 2 * a[i - 1] - a[i + w - 1];
      const sy = a[i + w - 1] + 2 * a[i + w] + a[i + w + 1] - a[i - w - 1] - 2 * a[i - w] - a[i - w + 1];
      const m = sx * sx + sy * sy; if (m > bm) { bm = m; bx = sx; by = sy; }
    }
    gx[i] = bx; gy[i] = by; mag[i] = Math.sqrt(bm);
  }
  // Seuil adaptatif : on garde ~12 % des pixels les plus contrastés.
  const hist = new Uint32Array(256); let mx = 1;
  for (let i = 0; i < n; i++) if (mag[i] > mx) mx = mag[i];
  for (let i = 0; i < n; i++) hist[Math.min(255, (mag[i] / mx * 255) | 0)]++;
  let acc = 0, cut = 255; for (; cut > 0; cut--) { acc += hist[cut]; if (acc > n * 0.12) break; }
  const thr = Math.max(cut / 255 * mx, 24);
  // Amincissement (non-maximum) puis votes de Hough orientés par le gradient.
  const R = Math.ceil(Math.hypot(w, h) / 2), NR = 2 * R + 1, H = new Float32Array(180 * NR), cx = w / 2, cy = h / 2;
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    const i = y * w + x, m = mag[i]; if (m < thr) continue;
    const ax = Math.abs(gx[i]), ay = Math.abs(gy[i]);
    let o; if (ax > 2.4 * ay) o = 1; else if (ay > 2.4 * ax) o = w; else o = (gx[i] * gy[i] > 0) ? w + 1 : w - 1;
    if (m < mag[i + o] || m < mag[i - o]) continue;
    let t0 = Math.round(Math.atan2(gy[i], gx[i]) * 180 / Math.PI); if (t0 < 0) t0 += 180; if (t0 >= 180) t0 -= 180;
    for (let dt = -3; dt <= 3; dt++) {
      const t = (t0 + dt + 180) % 180, r = Math.round((x - cx) * COS[t] + (y - cy) * SIN[t]) + R;
      H[t * NR + r] += m * (1 - Math.abs(dt) * 0.12);
    }
  }
  // Les droites les plus votées.
  const lines = [], Hc = H.slice();
  for (let k = 0; k < 32; k++) {
    let bi = 0, bv = 0; for (let i = 0; i < Hc.length; i++) if (Hc[i] > bv) { bv = Hc[i]; bi = i; }
    if (bv <= 0) break;
    const t = (bi / NR) | 0, r = bi % NR - R; lines.push({ t, r });
    for (let dt = -4; dt <= 4; dt++) {
      const tt = t + dt, wrap = tt < 0 || tt >= 180, t2 = (tt + 180) % 180, r2 = wrap ? -r : r;
      for (let dr = -4; dr <= 4; dr++) { const rr = r2 + dr + R; if (rr >= 0 && rr < NR) Hc[t2 * NR + rr] = 0; }
    }
  }
  const hor = lines.filter(l => Math.abs(l.t - 90) < 40).slice(0, 10);
  const ver = lines.filter(l => l.t < 50 || l.t > 130).slice(0, 10);
  if (hor.length < 2 || ver.length < 2) return null;
  const inter = (a, b) => {
    const det = COS[a.t] * SIN[b.t] - SIN[a.t] * COS[b.t]; if (Math.abs(det) < 1e-4) return null;
    return [(a.r * SIN[b.t] - SIN[a.t] * b.r) / det + cx, (COS[a.t] * b.r - a.r * COS[b.t]) / det + cy];
  };
  const yAt = l => l.r / (SIN[l.t] || 1e-3), xAt = l => l.r / (COS[l.t] || 1e-3);
  // Part d'un côté réellement soutenue par un bord net, dans la bonne orientation.
  const support = (p, q) => {
    const L = dist(p, q), nx = -(q[1] - p[1]) / L, ny = (q[0] - p[0]) / L, K = 44; let ok = 0, tot = 0;
    for (let s = 0; s < K; s++) {
      const f = 0.06 + 0.88 * s / (K - 1), x = Math.round(p[0] + (q[0] - p[0]) * f), y = Math.round(p[1] + (q[1] - p[1]) * f);
      if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue;
      tot++;
      let hit = false;
      for (let oy = -1; oy <= 1 && !hit; oy++) for (let ox = -1; ox <= 1 && !hit; ox++) {
        const i = (y + oy) * w + x + ox, m = mag[i];
        if (m > thr * 0.6 && Math.abs((gx[i] * nx + gy[i] * ny) / m) > 0.8) hit = true;
      }
      if (hit) ok++;
    }
    return tot < K * 0.5 ? 0 : ok / tot;
  };
  let best = null, outer = null;
  for (let a = 0; a < hor.length; a++) for (let b = a + 1; b < hor.length; b++) {
    let [T, B] = [hor[a], hor[b]]; if (yAt(T) > yAt(B)) [T, B] = [B, T];
    if (Math.abs(T.t - B.t) > 22) continue;
    for (let c = 0; c < ver.length; c++) for (let e = c + 1; e < ver.length; e++) {
      let [Lf, Rt] = [ver[c], ver[e]];
      const dv = Math.min(Math.abs(Lf.t - Rt.t), 180 - Math.abs(Lf.t - Rt.t)); if (dv > 22) continue;
      const q = [inter(T, Lf), inter(T, Rt), inter(B, Rt), inter(B, Lf)];
      if (q.some(p => !p || p[0] < -0.04 * w || p[0] > 1.04 * w || p[1] < -0.04 * h || p[1] > 1.04 * h)) continue;
      const qq = order(q);
      if (!convex(qq)) continue;
      const area = quadArea(qq) / (w * h); if (area < 0.1) continue;
      const sides = [dist(qq[0], qq[1]), dist(qq[1], qq[2]), dist(qq[2], qq[3]), dist(qq[3], qq[0])];
      if (Math.min(...sides) < 0.18 * Math.min(w, h)) continue;
      const cov = [0, 1, 2, 3].map(i => support(qq[i], qq[(i + 1) % 4]));
      const mean = cov.reduce((s, v) => s + v, 0) / 4, mn = Math.min(...cov);
      const score = mean * (0.45 + 0.55 * mn) + 0.12 * area;
      const cand = { q: qq, score, mn, mean, area };
      if (!best || score > best.score) best = cand;
      // Le contour du livre est le plus grand rectangle bien tracé : un cadre dessiné sur la couverture ne doit pas gagner.
      if (mn >= 0.5 && mean >= 0.62 && (!outer || area > outer.area * 1.04 || (area > outer.area * 0.96 && score > outer.score))) outer = cand;
    }
  }
  if (outer) best = outer;
  if (!best || best.mn < 0.22) return null;
  return { q: best.q.map(p => [Math.min(1, Math.max(0, p[0] / w)), Math.min(1, Math.max(0, p[1] / h))]), score: best.score, sure: best.mn >= 0.42 && best.mean >= 0.58 };
}

/* ================= Redressement et retouche ================= */
/* Vraie proportion largeur/hauteur d'un rectangle vu en perspective (méthode Zhang & He, centre optique au milieu). */
function trueRatio(q, sw, sh) {
  const c = [sw / 2, sh / 2], P = q.map(p => [p[0] - c[0], p[1] - c[1], 1]);
  const [m1, m2, m4, m3] = P; // haut-gauche, haut-droit, bas-droit, bas-gauche
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const k2 = dot(cross(m1, m4), m3) / dot(cross(m2, m4), m3), k3 = dot(cross(m1, m4), m2) / dot(cross(m3, m4), m2);
  const n2 = m2.map((v, i) => k2 * v - m1[i]), n3 = m3.map((v, i) => k3 * v - m1[i]);
  const naive = (dist(q[0], q[1]) + dist(q[3], q[2])) / (dist(q[0], q[3]) + dist(q[1], q[2]));
  const f2 = -(n2[0] * n3[0] + n2[1] * n3[1]) / (n2[2] * n3[2]);
  if (!isFinite(f2) || f2 <= 0 || Math.abs(n2[2] * n3[2]) < 1e-9) return naive;
  const f = Math.sqrt(f2), diag = Math.hypot(sw, sh);
  if (f < diag * 0.35 || f > diag * 6) return naive; // focale invraisemblable : image presque de face
  const r = Math.sqrt((n2[0] * n2[0] + n2[1] * n2[1]) / f2 + n2[2] * n2[2]) / Math.sqrt((n3[0] * n3[0] + n3[1] * n3[1]) / f2 + n3[2] * n3[2]);
  return isFinite(r) && r > 0.3 && r < 3 ? r : naive;
}
function rectify(src, quadPx, maxLong) {
  const q = quadPx;
  let Hh = Math.max(dist(q[0], q[3]), dist(q[1], q[2])), W = Hh * trueRatio(q, src.width, src.height);
  const long = Math.max(W, Hh), target = Math.min(maxLong || 1400, Math.max(900, long)), k = target / long;
  W = Math.round(W * k); Hh = Math.round(Hh * k);
  const m = 0.006; // on rogne un fil pour ne jamais garder la table au bord
  const Hm = homography([[-m * W, -m * Hh], [W * (1 + m), -m * Hh], [W * (1 + m), Hh * (1 + m)], [-m * W, Hh * (1 + m)]], q);
  const sw = src.width, sh = src.height, sd = src.getContext('2d').getImageData(0, 0, sw, sh).data;
  const out = document.createElement('canvas'); out.width = W; out.height = Hh;
  const ox = out.getContext('2d'), od = ox.createImageData(W, Hh), o = od.data;
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
    const X = x + 0.5, Y = y + 0.5, z = Hm[6] * X + Hm[7] * Y + 1;
    let u = (Hm[0] * X + Hm[1] * Y + Hm[2]) / z - 0.5, v = (Hm[3] * X + Hm[4] * Y + Hm[5]) / z - 0.5;
    u = Math.min(sw - 1.001, Math.max(0, u)); v = Math.min(sh - 1.001, Math.max(0, v));
    const x0 = u | 0, y0 = v | 0, fx = u - x0, fy = v - y0, i0 = (y0 * sw + x0) * 4, i1 = i0 + sw * 4, j = (y * W + x) * 4;
    for (let c = 0; c < 3; c++) {
      const top = sd[i0 + c] + (sd[i0 + 4 + c] - sd[i0 + c]) * fx, bot = sd[i1 + c] + (sd[i1 + 4 + c] - sd[i1 + c]) * fx;
      o[j + c] = top + (bot - top) * fy;
    }
    o[j + 3] = 255;
  }
  ox.putImageData(od, 0, 0);
  return out;
}
/* Lumière : balance des blancs prudente, niveaux, un peu de saturation et de netteté. */
function enhance(src) {
  const w = src.width, h = src.height, out = document.createElement('canvas'); out.width = w; out.height = h;
  const x = out.getContext('2d'); x.drawImage(src, 0, 0);
  const id = x.getImageData(0, 0, w, h), d = id.data, n = w * h;
  const lum = new Uint8Array(n), hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) { const l = (d[i * 4] * 77 + d[i * 4 + 1] * 150 + d[i * 4 + 2] * 29) >> 8; lum[i] = l; hist[l]++; }
  const pct = p => { let a = 0; for (let v = 0; v < 256; v++) { a += hist[v]; if (a >= n * p) return v; } return 255; };
  // Balance des blancs : seulement si les zones claires sont à peu près neutres (papier blanc, fond clair).
  const hiCut = pct(0.97); let sr = 0, sg = 0, sb = 0, c = 0;
  for (let i = 0; i < n; i++) if (lum[i] >= hiCut) { const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2]; if (Math.max(r, g, b) - Math.min(r, g, b) < 60) { sr += r; sg += g; sb += b; c++; } }
  let gr = 1, gg = 1, gb = 1;
  if (c > n * 0.01) { const m = (sr + sg + sb) / 3 / c; const cl = v => Math.min(1.18, Math.max(0.86, v)); gr = cl(m / (sr / c)); gg = cl(m / (sg / c)); gb = cl(m / (sb / c)); }
  // Niveaux : on étire sans écraser (noirs et blancs rognés de 0,5 % au plus).
  const lo = Math.min(pct(0.005), 48), hi = Math.max(pct(0.995), 190), k = 255 / Math.max(60, hi - lo);
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) { let t = Math.min(1, Math.max(0, (v - lo) * k / 255)); t = t < 0.5 ? 0.5 * Math.pow(2 * t, 1.08) : 1 - 0.5 * Math.pow(2 - 2 * t, 1.08); lut[v] = t * 255; }
  for (let i = 0; i < n; i++) {
    const j = i * 4; let r = lut[Math.min(255, d[j] * gr) | 0], g = lut[Math.min(255, d[j + 1] * gg) | 0], b = lut[Math.min(255, d[j + 2] * gb) | 0];
    const l = (r * 77 + g * 150 + b * 29) >> 8; const s = 1.1;
    d[j] = l + (r - l) * s; d[j + 1] = l + (g - l) * s; d[j + 2] = l + (b - l) * s;
  }
  // Netteté (masque flou, rayon 1).
  const copy = new Uint8ClampedArray(d);
  for (let y = 1; y < h - 1; y++) for (let x2 = 1; x2 < w - 1; x2++) {
    const j = (y * w + x2) * 4, W4 = w * 4;
    for (let k2 = 0; k2 < 3; k2++) {
      const bl = (copy[j - W4 + k2] + copy[j + W4 + k2] + copy[j - 4 + k2] + copy[j + 4 + k2] + 4 * copy[j + k2]) / 8;
      d[j + k2] = copy[j + k2] + 0.55 * (copy[j + k2] - bl);
    }
  }
  x.putImageData(id, 0, 0);
  return out;
}
function rotate(src) {
  const c = document.createElement('canvas'); c.width = src.height; c.height = src.width;
  const x = c.getContext('2d'); x.translate(c.width, 0); x.rotate(Math.PI / 2); x.drawImage(src, 0, 0); return c;
}

/* ================= Fichiers : image ou PDF ================= */
function fileToCanvas(file, maxSide) {
  maxSide = maxSide || 2400;
  if (/pdf$/i.test(file.type) || /\.pdf$/i.test(file.name || '')) return pdfToCanvas(file, maxSide);
  return new Promise((ok, ko) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const sc = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * sc); c.height = Math.round(img.naturalHeight * sc);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); ok(c);
    };
    img.onerror = () => { URL.revokeObjectURL(url); ko(new Error('Image illisible')); };
    img.src = url;
  });
}
let pdfjs = null;
async function pdfToCanvas(file, maxSide) {
  if (!pdfjs) {
    pdfjs = await import('./lib/pdfjs/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('lib/pdfjs/pdf.worker.min.mjs', document.baseURI).href;
  }
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise;
  const page = await doc.getPage(1), v1 = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: Math.min(4, maxSide / Math.max(v1.width, v1.height)) });
  const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: x, viewport: vp }).promise;
  doc.destroy();
  return c;
}

/* ================= Interface ================= */
const ICON = {
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  img: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M20.5 16l-5-5-8 8.5"/>',
  rot: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  full: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
  bolt: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>'
};
const svg = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;
let U = null;

function open(opts) {
  close(true);
  U = { opts: opts || {}, state: 'live', stream: null, quad: null, stable: 0, raf: 0, last: 0, still: null, corners: null, imported: false, mode: 'auto', rot: 0, auto: true, torch: false };
  const el = document.createElement('div'); el.className = 'scan'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
  el.innerHTML = `<div class="scan-top"><button class="scan-ic" data-s="close" aria-label="Fermer">${svg('x')}</button>
      <div class="scan-ttl"><b></b><span></span></div>${opts && opts.onSkip ? '<button class="scan-txt" data-s="skip">Passer</button>' : '<span style="width:44px"></span>'}</div>
    <div class="scan-stage"><video playsinline muted autoplay></video><canvas class="scan-still"></canvas><canvas class="scan-ov"></canvas><div class="scan-h"></div><canvas class="scan-loupe" width="120" height="120"></canvas></div>
    <p class="scan-hint"></p>
    <div class="scan-bar"></div>
    <input type="file" accept="image/*,application/pdf" hidden>`;
  document.body.appendChild(el); document.body.style.overflow = 'hidden';
  U.el = el; U.video = el.querySelector('video'); U.ov = el.querySelector('.scan-ov'); U.stillC = el.querySelector('.scan-still');
  U.loupe = el.querySelector('.scan-loupe'); U.file = el.querySelector('input[type=file]'); U.handles = el.querySelector('.scan-h');
  el.querySelector('.scan-ttl b').textContent = opts.title || 'Scanner une couverture';
  el.querySelector('.scan-ttl span').textContent = opts.subtitle || '';
  el.addEventListener('click', onClick);
  U.file.addEventListener('change', onFile);
  window.addEventListener('resize', layout);
  history.pushState({ o: 'scan' }, '');
  if (opts.file) return importFile(opts.file);
  startLive();
}
function close(silent) {
  if (!U) return;
  stopCam(); window.removeEventListener('resize', layout);
  U.el.remove(); document.body.style.overflow = '';
  const fromPop = silent === 'pop'; U = null;
  if (!fromPop && silent !== true && history.state && history.state.o === 'scan') (window.Scan.back || (() => history.back()))();
}

function setBar(html, hint) { U.el.querySelector('.scan-bar').innerHTML = html; U.el.querySelector('.scan-hint').textContent = hint || ''; }

/* ---------- Viseur ---------- */
async function startLive() {
  U.state = 'live'; U.quad = null; U.stable = 0;
  U.stillC.hidden = true; U.handles.innerHTML = ''; U.video.hidden = false;
  setBar(`<button class="scan-side" data-s="import">${svg('img')}<span>Importer</span></button>
    <button class="scan-shutter" data-s="shoot" aria-label="Prendre la photo"><svg viewBox="0 0 80 80"><circle class="r" cx="40" cy="40" r="36"/></svg><i></i></button>
    <button class="scan-side${U.auto ? ' on' : ''}" data-s="auto"><b>A</b><span>Auto</span></button>`,
    'Pose le livre à plat sur un fond uni, plutôt sombre, et cadre-le en entier.');
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return noCam();
  try {
    U.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } } });
  } catch (e) { return noCam(); }
  if (!U) { return; }
  U.video.srcObject = U.stream;
  try { await U.video.play(); } catch (e) {}
  const track = U.stream.getVideoTracks()[0], caps = track && track.getCapabilities ? track.getCapabilities() : {};
  if (caps.torch) U.el.querySelector('.scan-top').insertAdjacentHTML('beforeend', `<button class="scan-ic" data-s="torch" aria-label="Lampe">${svg('bolt')}</button>`);
  layout(); loop();
}
function noCam() {
  if (!U) return;
  U.video.hidden = true;
  setBar(`<label class="scan-big">Prendre une photo<input type="file" accept="image/*" capture="environment" hidden></label>
    <button class="scan-side" data-s="import">${svg('img')}<span>Importer</span></button>`,
    'La caméra n\'est pas disponible ici : prends une photo, tu pourras ensuite ajuster les coins.');
  U.el.querySelector('.scan-big input').addEventListener('change', onFile);
}
function stopCam() {
  if (U && U.stream) { U.stream.getTracks().forEach(t => t.stop()); U.stream = null; }
  if (U) cancelAnimationFrame(U.raf);
}
function box() {
  const st = U.el.querySelector('.scan-stage'), r = st.getBoundingClientRect();
  const sw = U.state === 'live' ? U.video.videoWidth : U.still.width, sh = U.state === 'live' ? U.video.videoHeight : U.still.height;
  if (!sw || !sh) return null;
  const s = Math.min(r.width / sw, r.height / sh), w = sw * s, h = sh * s;
  return { x: (r.width - w) / 2, y: (r.height - h) / 2, w, h, sw, sh, W: r.width, H: r.height };
}
function layout() {
  if (!U) return;
  const st = U.el.querySelector('.scan-stage'), r = st.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
  U.ov.width = r.width * dpr; U.ov.height = r.height * dpr; U.ov.style.width = r.width + 'px'; U.ov.style.height = r.height + 'px';
  if (U.state === 'adjust' || U.state === 'result') drawStill();
}
function drawQuad(q, b, strong, prog) {
  const x = U.ov.getContext('2d'), dpr = U.ov.width / b.W;
  x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, b.W, b.H);
  if (!q) return;
  const P = q.map(p => [b.x + p[0] * b.w, b.y + p[1] * b.h]);
  x.beginPath(); x.rect(0, 0, b.W, b.H); x.moveTo(P[0][0], P[0][1]); for (let i = 3; i >= 0; i--) x.lineTo(P[i][0], P[i][1]); x.closePath();
  x.fillStyle = 'rgba(0,0,0,.42)'; x.fill('evenodd');
  x.beginPath(); P.forEach((p, i) => i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])); x.closePath();
  x.lineWidth = strong ? 2.5 : 1.5; x.strokeStyle = strong ? '#fff' : 'rgba(255,255,255,.6)'; x.stroke();
  // Coins en équerre, plutôt que des points.
  x.lineWidth = 4; x.lineCap = 'round'; x.strokeStyle = strong ? '#fff' : 'rgba(255,255,255,.75)';
  P.forEach((p, i) => {
    const a = P[(i + 3) % 4], c = P[(i + 1) % 4], L = 18;
    const u = [(a[0] - p[0]) / dist(a, p) * L, (a[1] - p[1]) / dist(a, p) * L], v = [(c[0] - p[0]) / dist(c, p) * L, (c[1] - p[1]) / dist(c, p) * L];
    x.beginPath(); x.moveTo(p[0] + u[0], p[1] + u[1]); x.lineTo(p[0], p[1]); x.lineTo(p[0] + v[0], p[1] + v[1]); x.stroke();
  });
  const ring = U.el.querySelector('.scan-shutter .r');
  if (ring) { ring.style.strokeDashoffset = String(226 * (1 - (prog || 0))); }
}
function loop() {
  if (!U || U.state !== 'live') return;
  U.raf = requestAnimationFrame(loop);
  const t = performance.now(); if (t - U.last < 110) return; U.last = t;
  const v = U.video; if (!v.videoWidth) return;
  const b = box(); if (!b) return;
  let r = null; try { r = detect(v, v.videoWidth, v.videoHeight, 320); } catch (e) {}
  if (r) {
    if (U.quad) {
      const move = r.q.reduce((s, p, i) => s + Math.hypot(p[0] - U.quad[i][0], p[1] - U.quad[i][1]), 0) / 4;
      if (move < 0.08) { U.quad = U.quad.map((p, i) => [p[0] * 0.5 + r.q[i][0] * 0.5, p[1] * 0.5 + r.q[i][1] * 0.5]); U.stable = r.sure && move < 0.018 ? U.stable + 1 : Math.max(0, U.stable - 2); }
      else { U.quad = r.q; U.stable = 0; }
    } else { U.quad = r.q; U.stable = 0; }
    U.sure = r.sure; U.miss = 0;
  } else if (++U.miss > 4) { U.quad = null; U.stable = 0; }
  const need = 9, prog = U.auto ? Math.min(1, U.stable / need) : 0;
  drawQuad(U.quad, b, U.sure, prog);
  U.el.querySelector('.scan-hint').textContent = !U.quad ? 'Cadre le livre en entier, sur un fond uni.' : U.sure ? (U.auto ? 'Ne bouge plus…' : 'Bords trouvés : appuie pour prendre la photo.') : 'Rapproche-toi un peu, ou change de fond.';
  if (U.auto && U.stable >= need) shoot();
}
function shoot() {
  const v = U.video; if (!v.videoWidth) return;
  const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
  c.getContext('2d').drawImage(v, 0, 0);
  U.el.classList.add('flash'); setTimeout(() => U && U.el.classList.remove('flash'), 220);
  if (navigator.vibrate) navigator.vibrate(12);
  const hint = U.quad;
  stopCam(); U.imported = false;
  toAdjust(c, hint);
}

/* ---------- Ajustement des coins ---------- */
async function importFile(file) {
  stopCam();
  setBar('', 'Ouverture du fichier…');
  try {
    const c = await fileToCanvas(file);
    U.imported = !/^image\/jpe?g|heic/i.test(file.type) || /pdf/i.test(file.type);
    const isPdf = /pdf/i.test(file.type) || /\.pdf$/i.test(file.name || '');
    toAdjust(c, null, isPdf ? 'full' : 'detect');
  } catch (e) {
    setBar('<button class="scan-big" data-s="retake">Réessayer</button>', e && /import|module/i.test(String(e.message)) ? 'Impossible de lire ce PDF ici.' : 'Fichier illisible.');
  }
}
function toAdjust(canvas, hint, how) {
  U.state = 'adjust'; U.still = canvas; U.video.hidden = true; U.stillC.hidden = false;
  let q = null;
  if (how !== 'full') {
    let r = null; try { r = detect(canvas, canvas.width, canvas.height, 640); } catch (e) {}
    if (r && (r.sure || !hint)) q = r.q; else if (hint) q = hint;
    if (how === 'detect' && r && !r.sure) q = null;
  }
  U.found = !!q;
  U.corners = q || (how === 'full' || how === 'detect' ? [[0, 0], [1, 0], [1, 1], [0, 1]] : [[0.12, 0.08], [0.88, 0.08], [0.88, 0.92], [0.12, 0.92]]);
  setBar(`<button class="scan-side" data-s="retake">${svg('rot').replace('<path d="M20 4v7h-7"/>', '')}<span>Reprendre</span></button>
    <button class="scan-big" data-s="apply">Redresser</button>
    <button class="scan-side" data-s="full">${svg('full')}<span>Tout</span></button>`,
    U.found ? 'Vérifie les coins : fais-les glisser au besoin.' : 'Place les 4 coins sur ceux du livre.');
  layout(); drawStill(); makeHandles();
}
function drawStill() {
  const b = box(); if (!b) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1), c = U.stillC;
  const img = U.state === 'result' ? U.view : U.still;
  if (U.state === 'result') {
    const r = U.el.querySelector('.scan-stage').getBoundingClientRect(), pad = 28;
    const s = Math.min((r.width - pad * 2) / img.width, (r.height - pad * 2) / img.height);
    c.style.left = (r.width - img.width * s) / 2 + 'px'; c.style.top = (r.height - img.height * s) / 2 + 'px';
    c.style.width = img.width * s + 'px'; c.style.height = img.height * s + 'px';
    c.width = img.width * s * dpr; c.height = img.height * s * dpr;
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    c.classList.add('res');
    U.ov.getContext('2d').clearRect(0, 0, U.ov.width, U.ov.height);
    return;
  }
  c.classList.remove('res');
  c.style.left = b.x + 'px'; c.style.top = b.y + 'px'; c.style.width = b.w + 'px'; c.style.height = b.h + 'px';
  c.width = b.w * dpr; c.height = b.h * dpr;
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  drawQuad(U.corners, b, true);
  placeHandles();
}
function makeHandles() {
  U.handles.innerHTML = [0, 1, 2, 3].map(i => `<button class="scan-k" data-k="${i}" aria-label="Coin ${i + 1}"><i></i></button>`).join('');
  U.handles.querySelectorAll('.scan-k').forEach(h => h.addEventListener('pointerdown', drag));
  placeHandles();
}
function placeHandles() {
  const b = box(); if (!b || U.state !== 'adjust') return;
  U.handles.querySelectorAll('.scan-k').forEach(h => { const p = U.corners[+h.dataset.k]; h.style.transform = `translate(${b.x + p[0] * b.w}px,${b.y + p[1] * b.h}px)`; });
}
function drag(e) {
  e.preventDefault();
  const h = e.currentTarget, k = +h.dataset.k, b = box(), start = [e.clientX, e.clientY], p0 = U.corners[k].slice();
  h.setPointerCapture(e.pointerId); h.classList.add('on');
  const move = ev => {
    const nx = Math.min(1, Math.max(0, p0[0] + (ev.clientX - start[0]) / b.w)), ny = Math.min(1, Math.max(0, p0[1] + (ev.clientY - start[1]) / b.h));
    U.corners[k] = [nx, ny]; drawQuad(U.corners, b, true); placeHandles(); loupe(nx, ny, b);
  };
  const up = () => { h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); h.classList.remove('on'); U.loupe.classList.remove('on');
    if (!convex(U.corners.map(p => [p[0] * b.sw, p[1] * b.sh]))) U.corners = order(U.corners), drawQuad(U.corners, b, true), placeHandles(); };
  h.addEventListener('pointermove', move); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
  loupe(p0[0], p0[1], b);
}
function loupe(nx, ny, b) {
  const L = U.loupe, x = L.getContext('2d'), Z = 3, S = 120, src = U.still;
  const px = nx * src.width, py = ny * src.height, span = S / Z * (src.width / b.w);
  x.fillStyle = '#000'; x.fillRect(0, 0, S, S);
  x.drawImage(src, px - span / 2, py - span / 2, span, span, 0, 0, S, S);
  x.strokeStyle = '#fff'; x.lineWidth = 1.5; x.beginPath(); x.moveTo(S / 2, S / 2 - 14); x.lineTo(S / 2, S / 2 + 14); x.moveTo(S / 2 - 14, S / 2); x.lineTo(S / 2 + 14, S / 2); x.stroke();
  const sx = b.x + nx * b.w, sy = b.y + ny * b.h;
  L.style.transform = `translate(${Math.min(b.W - S - 8, Math.max(8, sx - S / 2))}px,${sy - S - 46 < 8 ? sy + 46 : sy - S - 46}px)`;
  L.classList.add('on');
}

/* ---------- Résultat ---------- */
function apply() {
  const q = order(U.corners.map(p => [p[0] * U.still.width, p[1] * U.still.height]));
  setBar('', 'Redressement…');
  setTimeout(() => {
    if (!U) return;
    U.flat = rectify(U.still, q, 1400);
    U.better = enhance(U.flat);
    U.mode = 'auto'; U.rot = 0;
    showResult();
  }, 30);
}
function current() {
  let c = U.mode === 'auto' ? U.better : U.flat;
  for (let i = 0; i < U.rot; i++) c = rotate(c);
  return c;
}
function showResult() {
  U.state = 'result'; U.handles.innerHTML = ''; U.view = current();
  setBar(`<div class="scan-seg"><button data-s="mode" data-v="auto" class="${U.mode === 'auto' ? 'on' : ''}">Corrigée</button><button data-s="mode" data-v="raw" class="${U.mode === 'raw' ? 'on' : ''}">Brute</button></div>
    <div class="scan-row"><button class="scan-side" data-s="back">${svg('full')}<span>Coins</span></button>
    <button class="scan-big" data-s="done">Utiliser</button>
    <button class="scan-side" data-s="rotate">${svg('rot')}<span>Tourner</span></button></div>`, '');
  layout(); drawStill();
}

/* ---------- Événements ---------- */
function onClick(e) {
  const t = e.target.closest('[data-s]'); if (!t || !U) return;
  switch (t.dataset.s) {
    case 'close': return close();
    case 'skip': { const f = U.opts.onSkip; close(); return f && f(); }
    case 'import': return U.file.click();
    case 'shoot': return U.state === 'live' && shoot();
    case 'auto': U.auto = !U.auto; t.classList.toggle('on', U.auto); U.stable = 0; return;
    case 'torch': { const tr = U.stream && U.stream.getVideoTracks()[0]; U.torch = !U.torch; if (tr) tr.applyConstraints({ advanced: [{ torch: U.torch }] }).catch(() => {}); t.classList.toggle('on', U.torch); return; }
    case 'retake': U.el.querySelector('.scan-top [data-s=torch]') && U.el.querySelector('.scan-top [data-s=torch]').remove(); return startLive();
    case 'full': U.corners = [[0, 0], [1, 0], [1, 1], [0, 1]]; return drawStill();
    case 'apply': return apply();
    case 'back': U.state = 'adjust'; setBar(`<button class="scan-side" data-s="retake">${svg('rot').replace('<path d="M20 4v7h-7"/>', '')}<span>Reprendre</span></button><button class="scan-big" data-s="apply">Redresser</button><button class="scan-side" data-s="full">${svg('full')}<span>Tout</span></button>`, 'Fais glisser les coins au besoin.'); layout(); drawStill(); return makeHandles();
    case 'mode': U.mode = t.dataset.v; return showResult();
    case 'rotate': U.rot = (U.rot + 1) % 4; U.view = current(); return drawStill();
    case 'done': { const out = current(), f = U.opts.onDone; close(); return f && f(out); }
  }
}
function onFile(e) {
  const f = e.target.files && e.target.files[0]; e.target.value = '';
  if (f && U) importFile(f);
}

window.Scan = { open, close, isOpen: () => !!U, back: null, detect, trueRatio, rectify, enhance, fileToCanvas, homography };
})();
