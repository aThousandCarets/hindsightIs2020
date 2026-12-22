/* Lightweight PWA shell: offline/online status pill and safe service worker registration. */
(function (global) {
  "use strict";

  const OFFLINE_COPY = "Offline — cached puzzle ready";

  function registerWorker(nav) {
    try {
      const reg = nav && nav.serviceWorker && typeof nav.serviceWorker.register === "function"
        ? nav.serviceWorker.register("./sw.js")
        : null;
      if (reg && typeof reg.catch === "function") reg.catch(() => {});
    } catch { /* ignore registration errors */ }
  }

  function initPwaShell(opts = {}) {
    const doc = "doc" in opts ? opts.doc : global.document;
    const win = "win" in opts ? opts.win : global;
    const nav = "nav" in opts ? opts.nav : (win && win.navigator) || global.navigator;
    const statusEl = "statusEl" in opts
      ? opts.statusEl
      : (doc && typeof doc.getElementById === "function" ? doc.getElementById("pwa-status") : null);

    registerWorker(nav);

    const syncStatus = (online) => {
      if (!statusEl) return;
      const isOnline = typeof online === "boolean" ? online : !(nav && nav.onLine === false);
      const p = global.HindsightKobanPolicies?.pwaSw;
      const r = p?.tryStep(p.INITIAL_STATE, p.Event.OnlineSync, { ...p.defaultContext(), is_online: isOnline });
      const state = r && r.ok ? r.next : (isOnline ? "online" : "offline");
      if (state === "online") {
        statusEl.hidden = true;
        statusEl.textContent = "";
        if (statusEl.dataset) statusEl.dataset.state = state;
      } else {
        statusEl.textContent = OFFLINE_COPY;
        if (statusEl.dataset) statusEl.dataset.state = state;
        statusEl.hidden = false;
      }
    };

    const onOffline = () => syncStatus(false);
    const onOnline = () => syncStatus(true);

    syncStatus();
    win?.addEventListener?.("offline", onOffline);
    win?.addEventListener?.("online", onOnline);

    return {
      syncStatus,
      destroy() {
        win?.removeEventListener?.("offline", onOffline);
        win?.removeEventListener?.("online", onOnline);
      },
    };
  }

  const api = { OFFLINE_COPY, initPwaShell };
  global.HindsightPwaShell = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (global.document && !global.__HINDSIGHT_PWA_NO_AUTO__) initPwaShell();
})(typeof window !== "undefined" ? window : globalThis);
