// 문결 웹판 2.6.39
const CACHE = "mungyeol-web-2.6.39-85162138";
const FONTS = "mungyeol-web-fonts";
const SHELL = ["./","index.html","manifest.webmanifest","icons/icon-192.png","web-host.css","bundled-fonts.js","vendor/pako_inflate.min.js","hangul.js","hwpx-shared.js","cloud-editor-shared.js","ai-collaboration.js","free-voice.js","cloud-media.js","cloud-ai.js","cloud-setup.js","web-ai.js","web-host.js","app.css","readaloud.css","table-resize.css","table-keys.css","aiteam.css","ribbon.css","chart.css","print.css","notes.css","findreplace.css","formula.css","update-check.css","platform.css","rulers.css","aifill.css","ai-proofing.css","contextmenu.css","dictionary.css","equation.css","fonts.css","toc.css","peer-review.css","comments.css","icons.js","proofing.js","character-map.js","docx-import.js","docx-writer.js","model-guide.js","hwp-char.js","paragraph-spacing.js","app.js","chatgpt-plan-setup.js","zoom-settings.js","auto-link.js","editor-text-ranges.js","ai-proofing.js","ai-formatting.js","ai-formatting.css","fonts.js","font-picker.js","clipboard.js","table-resize.js","rulers.js","ribbon.js","toc.js","peer-review.js","chart.js","aiinsert.js","aifill.js","review.js","colorpick.js","objects.js","readaloud.js","shapes.js","equation.js","formula.js","aipolicy.js","aiteam.js","rotate.js","overtype.js","autosave.js","changelog.js","whatsnew.js","findreplace.js","print.js","notes.js","comments.js","hwpfit.js","update-check.js","statusbar.js","contextmenu.js","shortcuts.js","table-keys.js","dictionary.js","mac.js"];
self.addEventListener("install", (e) => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {})); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("mungyeol-web-") && k !== CACHE && k !== FONTS).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || !url.pathname.startsWith(new URL("./", self.registration.scope).pathname)) return;
  if (url.pathname.includes("/bundled-fonts/")) {
    e.respondWith(caches.open(FONTS).then((c) => c.match(req).then((hit) => hit || fetch(req).then((res) => { if (res.ok) c.put(req, res.clone()).catch(() => {}); return res; }))));
    return;
  }
  e.respondWith(fetch(req).then((res) => {
    if (res.ok && res.type === "basic") { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {}); }
    return res;
  }).catch(() => caches.match(req, { ignoreSearch: req.mode === "navigate" }).then((r) => r || Response.error())));
});
