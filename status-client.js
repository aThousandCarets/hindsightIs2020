/* Ring-3 textContent-only status & theme controller for Hindsight is 2020. */
(function (global) {
  "use strict";
  const STATE_LABEL = {
    operational: "Operational ✓", degraded: "Degraded !",
    maintenance: "Maintenance ◐", outage: "Outage ×", unavailable: "Unavailable ○",
  };
  const getSchema = () => global.HSStatusSchema || (typeof require === "function" ? require("./status-schema.js") : null);
  const stepSt = (ev, f) => { const p = global.HindsightKobanPolicies?.statusClient; const r = p?.tryStep(p.INITIAL_STATE, ev, { ...p.defaultContext(), ...f }); return r && r.ok ? r.next : null; };
  async function fetchJson(url, parse, signal, S) {
    try {
      const res = await fetch(url, { cache: "no-store", signal, headers: { Accept: "application/json" } });
      const cl = Number(res.headers && res.headers.get ? res.headers.get("content-length") || 0 : 0);
      const res_ok = Boolean(res.ok), is_json = Boolean(S.isJsonResponse(res)), cl_ok = !(Number.isFinite(cl) && cl > S.MAX_EDGE_BYTES);
      const gate = stepSt("fetch_gate", { res_ok, is_json, cl_ok });
      if (gate ? gate !== "read_body" : (!res_ok || !is_json || !cl_ok)) return null;
      if (typeof res.text === "function") {
        const txt = await res.text();
        return txt.length <= S.MAX_EDGE_BYTES ? parse(JSON.parse(txt)) : null;
      }
      return parse(await res.json());
    } catch { return null; }
  }

  const setText = (root, sel, val) => { const el = root.querySelector(sel); if (el) el.textContent = val; };

  function renderList(doc, el, items, etas, fmt) {
    if (!el) return;
    const mk = (t, m) => {
      const li = doc.createElement("li"), title = doc.createElement("span"), meta = doc.createElement("span");
      li.className = "hs-status-item"; title.className = "hs-status-item-title"; title.textContent = t;
      meta.className = "hs-status-item-meta"; meta.textContent = m; li.append(title, meta); return li;
    };
    const nodes = items.map((m) => mk(m.title, m.target_epoch && m.target_epoch > 0 ? fmt(m.target_epoch) : (m.status || "active")));
    for (const e of etas) nodes.push(mk(`${e.label} (${e.confidence_band})`, fmt(e.window_epoch)));
    if (nodes.length === 0) nodes.push(mk("No live milestone or window data available.", "Unavailable"));
    el.replaceChildren(...nodes);
  }

  function wireThemeBtn(doc, win) {
    const P = global.HindsightPrefs, btn = doc.getElementById("theme-btn"), live = doc.getElementById("theme-status");
    if (!P || !btn) return () => {};
    const storage = P.safeStorage(win); let current = P.loadTheme(storage);
    const sync = (announce) => {
      const chosen = P.applyTheme(doc, current, storage); btn.textContent = `Theme: ${chosen.label}`;
      if (announce && live) live.textContent = `Theme set to ${chosen.label}`;
    };
    const onClick = () => { current = P.nextThemeId(current); sync(true); };
    btn.addEventListener("click", onClick); sync(false);
    return () => btn.removeEventListener("click", onClick);
  }

  function mountStatusPage(root, docRef, winRef) {
    const S = getSchema(), doc = docRef || global.document, win = winRef || global;
    if (!S || !root || !doc || root.dataset.statusMounted === "1") return () => {};
    root.dataset.statusMounted = "1";
    let activeCtrl = null, timer = 0;
    const btn = root.querySelector("[data-status-refresh]"), drawerBtn = root.querySelector("[data-stats-toggle]"), drawer = root.querySelector("[data-stats-drawer]");
    const stopTheme = wireThemeBtn(doc, win);
    const refresh = async () => {
      if (activeCtrl) activeCtrl.abort();
      clearTimeout(timer);
      activeCtrl = typeof AbortController === "function" ? new AbortController() : null;
      if (activeCtrl) timer = setTimeout(() => activeCtrl.abort("timeout"), 2500);
      const signal = activeCtrl ? activeCtrl.signal : undefined;
      if (btn) { btn.disabled = true; btn.setAttribute("aria-busy", "true"); }
      const [s1, s2, s3, st, ms, bc] = await Promise.all([
        fetchJson("/v1/status.json", S.parsePublicStatus, signal, S),
        fetchJson("/status.json", S.parsePublicStatus, signal, S),
        fetchJson("/public-edge.json", S.parsePublicStatus, signal, S),
        fetchJson("/v1/stats.json", S.parsePublicStats, signal, S),
        fetchJson("/v1/milestones.json", S.parseMilestones, signal, S),
        fetchJson("/v1/build-craft.json", S.parseBuildCraft, signal, S),
      ]);
      clearTimeout(timer);
      const liveStatus = s1 || s2 || s3, status = liveStatus || S.FALLBACK_STATUS, stats = st || S.FALLBACK_STATS;
      const milestones = ms || S.FALLBACK_MILESTONES, build_craft = bc || S.FALLBACK_BUILD_CRAFT, s = stats.stats;
      root.dataset.edgeState = status.state;
      setText(root, "[data-status-badge]", STATE_LABEL[status.state] || "Unavailable ○"); setText(root, "[data-status-source]", liveStatus || st ? "Live edge snapshot" : "Static fallback snapshot");
      setText(root, "[data-status-headline]", status.headline); setText(root, "[data-status-domain]", status.domain);
      setText(root, "[data-status-updated]", S.formatEpochUtc(status.updated_epoch)); setText(root, "[data-status-services]", status.services_ok !== undefined ? String(status.services_ok) : "Unavailable");
      const upMode = stepSt("uptime_mode", { has_stats: Boolean(s), uptime_zero: Boolean(s && s.uptime_bp === 0) }) || (!s ? "unavailable" : (s.uptime_bp === 0 ? "tracking" : "percent"));
      setText(root, "[data-stat-uptime]", upMode === "tracking" ? "Tracking" : (upMode === "percent" ? `${(s.uptime_bp / 100).toFixed(2)}%` : "Unavailable")); setText(root, "[data-stat-projects]", s ? String(s.active_projects) : "Unavailable");
      setText(root, "[data-stat-builds]", s ? String(s.verified_builds_30d) : "Unavailable"); setText(root, "[data-stat-bucket]", s ? S.formatBucket(s.median_build_bucket) : "Unavailable");
      setText(root, "[data-craft-summary]", build_craft.summary); setText(root, "[data-status-raw]", S.boundRawJson({ status, stats, milestones, build_craft }));
      renderList(doc, root.querySelector("[data-milestones-list]"), milestones, stats.etas, S.formatEpochUtc);
      if (btn) { btn.disabled = false; btn.setAttribute("aria-busy", "false"); }
    };

    const onToggle = () => {
      if (!drawerBtn || !drawer) return;
      const open = drawerBtn.getAttribute("aria-expanded") === "true";
      drawerBtn.setAttribute("aria-expanded", String(!open)); drawer.hidden = open;
    };
    btn && btn.addEventListener("click", refresh); drawerBtn && drawerBtn.addEventListener("click", onToggle); void refresh();
    const cleanup = () => {
      clearTimeout(timer); activeCtrl && activeCtrl.abort(); stopTheme();
      btn && btn.removeEventListener("click", refresh); drawerBtn && drawerBtn.removeEventListener("click", onToggle); delete root.dataset.statusMounted;
    };
    win && win.addEventListener && win.addEventListener("pagehide", cleanup, { once: true });
    return cleanup;
  }

  if (!global.__HS_STATUS_NO_AUTO__ && global.document) { const root = global.document.getElementById("hs-status-root"); if (root) mountStatusPage(root, global.document, global); }
  const api = { mountStatusPage, STATE_LABEL }; if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.HSStatusClient = api;
})(typeof window !== "undefined" ? window : globalThis);
