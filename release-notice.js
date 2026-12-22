/* Quiet client release notice banner with user-controlled reload and focus restore. */
(function (global) {
  "use strict";

  const RELEASE_ENDPOINT = "/verified-release.json";
  const POLL_INTERVAL_MS = 60000;
  const VERIFIED_COPY = "A fresh update is ready — reload when you're ready.";
  const ROLLBACK_COPY = "We noticed a hiccup with the latest update and already restored the stable version. Your work is saved — reload when you're ready.";

  function classifyBanner(notice, baselineId, dismissedIds) {
    const has_notice = Boolean(notice), is_dismissed = Boolean(has_notice && dismissedIds?.has(notice.release_id));
    const is_rollback = Boolean(has_notice && notice.state === "rolled_back_to_safe");
    const preserve_state = Boolean(has_notice && notice.preserve_client_state === true);
    const is_verified = Boolean(has_notice && notice.state === "verified");
    const has_baseline = baselineId !== null, id_changed = Boolean(has_notice && has_baseline && notice.release_id !== baselineId);
    const pol = global.HindsightKobanPolicies?.releaseBanner;
    if (pol) {
      const r = pol.tryStep(pol.INITIAL_STATE, pol.Event.Select, { ...pol.defaultContext(), has_notice, is_dismissed, is_rollback, preserve_state, is_verified, has_baseline, id_changed });
      if (r && r.ok) return r.next;
    }
    if (!has_notice || is_dismissed) return "none";
    return is_rollback ? (preserve_state ? "rollback" : "none") : (is_verified && has_baseline && id_changed ? "verified" : "none");
  }
  function selectBannerSpec(notice, baselineId, dismissedIds) {
    const kind = classifyBanner(notice, baselineId, dismissedIds);
    if (kind === "rollback") return { kind, releaseId: notice.release_id, message: ROLLBACK_COPY, primaryLabel: "Save & Reload", secondaryLabel: "Dismiss" };
    if (kind === "verified") return { kind, releaseId: notice.release_id, message: VERIFIED_COPY, primaryLabel: "Reload", secondaryLabel: "Later" };
    return null;
  }
  async function fetchReleaseNotice(fetchFn, stateApi) {
    if (typeof fetchFn !== "function") return null;
    try {
      const res = await fetchFn(RELEASE_ENDPOINT, { cache: "no-store" });
      return res?.ok ? stateApi.parseReleaseNotice(await res.json()) : null;
    } catch { return null; }
  }
  function makeBtn(doc, mod, label, onClick) {
    const btn = Object.assign(doc.createElement("button"), { type: "button", className: "release-notice__btn release-notice__btn--" + mod, textContent: label });
    btn.addEventListener("click", onClick); return btn;
  }
  function renderReleaseBanner(doc, spec, onReload, onDismiss) {
    const aside = Object.assign(doc.createElement("aside"), { className: "release-notice release-notice--" + spec.kind });
    for (const [k, v] of [["role", "status"], ["aria-live", "polite"], ["aria-atomic", "true"], ["data-release-notice", spec.releaseId]]) aside.setAttribute(k, v);
    const text = Object.assign(doc.createElement("p"), { className: "release-notice__text", textContent: spec.message });
    const actions = Object.assign(doc.createElement("div"), { className: "release-notice__actions" });
    actions.append(makeBtn(doc, "primary", spec.primaryLabel, onReload), makeBtn(doc, "secondary", spec.secondaryLabel, onDismiss));
    aside.append(text, actions); return aside;
  }
  function safeSession(win) { try { return win.sessionStorage; } catch { return null; } }
  function restoreFocus(doc, prior) {
    const attached = prior && prior !== doc.body && (typeof prior.isConnected === "boolean" ? prior.isConnected : Boolean(prior.parentNode));
    const target = attached ? prior : doc.querySelector?.('main, [role="main"], h1');
    if (!target) return;
    if (!attached && !target.hasAttribute?.("tabindex")) target.tabIndex = -1;
    target.focus?.({ preventScroll: true });
  }

  function initReleaseNotice(opts = {}) {
    const stateApi = opts.stateApi || global.HindsightReleaseState, doc = opts.doc || global.document, win = opts.win || global;
    if (!stateApi || !doc || !win) return null;
    const storage = "storage" in opts ? opts.storage : safeSession(win);
    const fetchFn = "fetchFn" in opts ? opts.fetchFn : (typeof win.fetch === "function" ? win.fetch.bind(win) : null);
    const intervalMs = typeof opts.intervalMs === "number" ? opts.intervalMs : POLL_INTERVAL_MS;
    stateApi.restorePageState(doc, win, storage);
    let baselineId = null, activeBanner = null, activeReleaseId = null, inFlight = false, lastFocus = null;
    const dismissed = new Set(stateApi.readAckIds(storage));
    const recordFocus = (el) => { if (el && el !== doc.body && el !== doc.documentElement && !activeBanner?.contains?.(el)) lastFocus = el; };
    recordFocus(doc.activeElement);
    const removeBanner = () => {
      const banner = activeBanner, hadFocus = Boolean(banner && doc.activeElement && banner.contains?.(doc.activeElement));
      if (banner?.remove) banner.remove(); else banner?.parentNode?.removeChild?.(banner);
      activeBanner = null; activeReleaseId = null;
      if (hadFocus) restoreFocus(doc, lastFocus);
    };
    const checkNow = async () => {
      if (inFlight) return null;
      inFlight = true;
      try {
        const notice = await fetchReleaseNotice(fetchFn, stateApi);
        if (!notice) return null;
        if (baselineId === null) baselineId = notice.release_id;
        const spec = selectBannerSpec(notice, baselineId, dismissed);
        if (!spec || activeReleaseId === spec.releaseId) return spec;
        recordFocus(doc.activeElement);
        removeBanner();
        const onReload = () => {
          stateApi.rememberAckId(storage, spec.releaseId);
          stateApi.savePageState(storage, win.location?.pathname || "/", stateApi.capturePageState(doc, win)); win.location?.reload?.();
        };
        const onDismiss = () => { dismissed.add(spec.releaseId); if (spec.kind === "rollback") stateApi.rememberAckId(storage, spec.releaseId); removeBanner(); };
        const banner = renderReleaseBanner(doc, spec, onReload, onDismiss);
        (doc.body?.append ? doc.body.append(banner) : doc.body?.appendChild?.(banner));
        activeBanner = banner; activeReleaseId = spec.releaseId;
        return spec;
      } finally { inFlight = false; }
    };
    const onVisibility = () => { if (doc.visibilityState === "visible") void checkNow(); }, onFocusIn = (e) => recordFocus(e?.target);
    doc.addEventListener?.("visibilitychange", onVisibility); doc.addEventListener?.("focusin", onFocusIn);
    const timer = intervalMs > 0 ? win.setInterval?.(() => { if (doc.visibilityState !== "hidden") void checkNow(); }, intervalMs) ?? null : null;
    if (!opts.deferInitialCheck) void checkNow();
    return { checkNow, destroy() { doc.removeEventListener?.("visibilitychange", onVisibility); doc.removeEventListener?.("focusin", onFocusIn); if (timer !== null) win.clearInterval?.(timer); removeBanner(); } };
  }

  const api = { RELEASE_ENDPOINT, POLL_INTERVAL_MS, VERIFIED_COPY, ROLLBACK_COPY, selectBannerSpec, fetchReleaseNotice, renderReleaseBanner, initReleaseNotice };
  global.HindsightReleaseNotice = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (global.document && !global.__HINDSIGHT_RELEASE_NO_AUTO__) initReleaseNotice();
})(typeof window !== "undefined" ? window : globalThis);
