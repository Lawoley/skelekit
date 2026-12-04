---
inclusion: always
---

# Steering — Offline First

1. **Every feature must work in airplane mode.** Before finishing any task, ask: does this still work with the network off? If it needs a network call at runtime, it is wrong — redesign it.
2. **All data lives in IndexedDB (via Dexie).** No `fetch` for app data, no remote APIs, no CDN-loaded libraries at runtime. Dexie is imported as a module from the local project files (vendored under `kit/vendor/` if needed), never from a live CDN URL.
3. **The service worker caches the app shell only** (HTML, CSS, JS, manifest). It never caches record data — records live in IndexedDB, not the cache.
4. **The offline indicator is always visible** in the app header. Going offline is a normal state for our users, never an error state: no scary banners, no blocked screens. Wording when offline: "Offline — records are saved in this browser."
5. **No accounts, no sign-in, no telemetry.** An app must open and be usable instantly on a fresh phone.
6. **Design for modest hardware:** small payloads, no heavy frameworks, big touch targets (minimum ~48px), readable contrast, no animation that blocks input.
7. **Print is a feature, not an afterthought:** report views must print cleanly — app chrome hidden, content only.
