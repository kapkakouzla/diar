/* Den po dni — service worker.
   Díky němu se diář po přidání na plochu otevírá jako aplikace
   a funguje i bez internetu. Zápisy se dál ukládají jen do
   zařízení (localStorage), sem se nic neposílá.

   DŮLEŽITÉ: tenhle soubor musí ležet vedle index.html ve stejné
   složce (na GitHub Pages v kořeni repozitáře / složky diáře).
   Service worker ovládá jen stránky ve své složce a pod ní —
   ze složky assets/ by na index.html nedosáhl a offline režim
   ani instalace by nefungovaly. */
"use strict";

var CACHE = "den-po-dni-v3.2.2-pwa";
/* Kořen diáře: složka, ve které leží sw.js i index.html
   (na GitHub Pages třeba https://kapkakouzla.github.io/diar/). */
var ROOT = self.registration.scope;
var CORE = [
  ROOT,
  ROOT + "index.html",
  ROOT + "manifest.webmanifest",
  ROOT + "icon-192.png",
  ROOT + "icon-512.png",
  ROOT + "icon-maskable-512.png",
  ROOT + "apple-touch-icon.png"
];

/* Písma z Google Fonts předuložit hned při instalaci, aby diář
   vypadal stejně i při prvním otevření bez internetu. Adresa
   stylopisu se přečte z index.html, ať se tu nemusí udržovat. */
function precacheFonts(cache) {
  return cache.match(ROOT + "index.html").then(function (res) {
    return res ? res.text() : "";
  }).then(function (html) {
    var m = html.match(/https:\/\/fonts\.googleapis\.com\/css2\?[^"']+/);
    if (!m) return null;
    var cssUrl = m[0].replace(/&amp;/g, "&");
    return fetch(cssUrl).then(function (cssRes) {
      if (!cssRes.ok) return null;
      var copy = cssRes.clone();
      return cssRes.text().then(function (css) {
        return cache.put(cssUrl, copy).then(function () {
          var urls = css.match(/https:\/\/fonts\.gstatic\.com\/[^)]+/g) || [];
          return Promise.all(urls.map(function (url) {
            return cache.add(url).catch(function () { /* písmo se stáhne příště */ });
          }));
        });
      });
    });
  }).catch(function () { /* bez písem diář funguje taky, jen jiným písmem */ });
}

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      /* Každý soubor zvlášť: když některý chybí, instalace
         kvůli němu nespadne. */
      return Promise.all(CORE.map(function (url) {
        return cache.add(url).catch(function () { /* soubor tu není, nevadí */ });
      })).then(function () { return precacheFonts(cache); });
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        return key === CACHE ? null : caches.delete(key);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);

  /* Otevření diáře: nejdřív čerstvá verze ze sítě (ať se aktualizace
     projeví hned), bez internetu uložená kopie. */
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (cache) { cache.put(ROOT + "index.html", copy); });
        }
        return res;
      }).catch(function () {
        return caches.match(ROOT + "index.html").then(function (hit) {
          return hit || caches.match(ROOT);
        });
      })
    );
    return;
  }

  /* Písma z Google Fonts: uložit a příště brát z cache,
     aby diář vypadal stejně i offline. */
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    event.respondWith(
      caches.match(req).then(function (hit) {
        return hit || fetch(req).then(function (res) {
          if (res && res.ok) {
            var copy = res.clone();
            caches.open(CACHE).then(function (cache) { cache.put(req, copy); });
          }
          return res;
        });
      })
    );
    return;
  }

  /* Ostatní soubory diáře (ikony, manifest): hned z cache,
     na pozadí tiše obnovit. */
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(req).then(function (hit) {
        var fresh = fetch(req).then(function (res) {
          if (res && res.ok) {
            var copy = res.clone();
            caches.open(CACHE).then(function (cache) { cache.put(req, copy); });
          }
          return res;
        }).catch(function () { return hit || Response.error(); });
        return hit || fresh;
      })
    );
  }
});

/* Push připomínky ze serveru diáře (v2.9). */
self.addEventListener("push", function (event) {
  var data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) {
    data = { title: "Den po dni", body: event.data ? event.data.text() : "" };
  }
  var title = data.title || "Den po dni";
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || "",
    icon: ROOT + "icon-192.png",
    badge: ROOT + "icon-192.png",
    data: { url: (!data.url || data.url === "/") ? "https://diar.kapkakouzla.cz/app/" : data.url }
  }));
});
self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var url = (event.notification.data && event.notification.data.url) || "https://diar.kapkakouzla.cz/app/";
  if (url === "/") url = "https://diar.kapkakouzla.cz/app/";
  event.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].url.indexOf(ROOT) === 0 && "focus" in list[i]) return list[i].focus();
    }
    return clients.openWindow(url);
  }));
});
