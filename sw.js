// Garde l'appli disponible hors ligne. Les données passent toujours par le réseau (et le cache local de l'appli).
// v4.7 : les disques (bac et mur de pochettes, écoutes), rangés dans le même Sheet que les livres.
// v4.6 : pile à lire, objectif, demi-étoiles, retour arrière partout, sauvegardes, lien visiteur, import d'une liste.
// v4.5 : étiquettes et filtres, records, achats détaillés.
// v4.4 : vue par les tranches, vitrine, dédicace (pas de changement du script Google).
// v4.3 : les couvertures de tes livres sont aussi gardées sur le téléphone (librairie sans réseau, métro).
const V = 'bib-v4.7.0';
const COVERS = 'bib-covers';
const SHELL = ['./', 'index.html', 'style.css', 'scan.js', 'isbn.js', 'app.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/apple-touch-icon.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V && k !== COVERS).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  const same = u.origin === location.origin, font = /fonts\.(googleapis|gstatic)\.com$/.test(u.hostname);
  // Couverture d'un autre site : celle gardée sur le téléphone si on l'a, sinon le réseau.
  if (!same && e.request.destination === 'image' && e.request.mode === 'no-cors') {
    e.respondWith(caches.open(COVERS).then(c => c.match(e.request.url)).then(r => r || fetch(e.request)));
    return;
  }
  if (!same && !font) return;
  // Réseau d'abord pour l'appli (mises à jour immédiates), cache si hors ligne.
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok || r.type === 'opaque') { const c = r.clone(); caches.open(V).then(x => x.put(e.request, c)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: same })));
});
// L'appli envoie la liste des couvertures de tes livres : on garde celles-là, on oublie les autres.
self.addEventListener('message', e => {
  if (e.data && e.data.t === 'covers') e.waitUntil(warm(e.data.urls || [], e.source));
});
async function warm(urls, client) {
  const c = await caches.open(COVERS), keys = await c.keys(), want = new Set(urls);
  await Promise.all(keys.filter(k => !want.has(k.url)).map(k => c.delete(k)));
  const have = new Set(keys.map(k => k.url));
  const todo = urls.filter(u => !have.has(u));
  let done = urls.length - todo.length, i = 0, n = 0;
  const say = () => client && client.postMessage({ t: 'covers', done, total: urls.length });
  const worker = async () => {
    while (i < todo.length) {
      const u = todo[i++];
      try {
        const r = await fetch(new Request(u, { mode: 'no-cors', referrerPolicy: 'no-referrer' }));
        if (r.ok || r.type === 'opaque') { await c.put(u, r); done++; }
      } catch (err) {}
      if (++n % 25 === 0) say();
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  say();
}
