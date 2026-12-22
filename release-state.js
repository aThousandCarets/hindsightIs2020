/* Release notice validation and local form/scroll preservation helper. */
(function (global) {
  "use strict";
  const RELEASE_STATE_PREFIX = "site_release_state_v1:";
  const RELEASE_ACK_KEY = "site_release_ack_v1";
  const SKIP_TYPES = new Set(["password", "hidden", "file", "submit", "button", "reset", "image"]);
  const stepRel = (ev, f) => { const p = global.HindsightKobanPolicies?.releaseNotice; const r = p?.tryStep(p.INITIAL_STATE, ev, { ...p.defaultContext(), ...f }); return r && r.ok ? r.next : null; };
  function parseReleaseNotice(raw) {
    const is_obj = Boolean(raw && typeof raw === "object" && !Array.isArray(raw));
    const schema_v1 = Boolean(is_obj && raw.schema_version === 1);
    const id = is_obj && typeof raw.release_id === "string" ? raw.release_id.trim() : "";
    const st = stepRel("parse_notice", { is_obj, schema_v1, has_id: Boolean(id), is_verified: Boolean(is_obj && raw.state === "verified"), is_rollback: Boolean(is_obj && raw.state === "rolled_back_to_safe") });
    if (st ? st === "reject" : (!is_obj || !schema_v1 || !id || (raw.state !== "verified" && raw.state !== "rolled_back_to_safe"))) return null;
    return { schema_version: 1, release_id: id, state: st || raw.state, preserve_client_state: raw.preserve_client_state === true };
  }
  const stateStorageKey = pathname => RELEASE_STATE_PREFIX + (pathname || "/");
  const fieldType = el => String(el.type || (el.getAttribute && el.getAttribute("type")) || "").toLowerCase();
  function shouldSkipField(el) {
    const okObj = Boolean(el && typeof el === "object"), tag = okObj ? String(el.tagName || "").toUpperCase() : "";
    const is_field_tag = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
    const not_skip_type = okObj && !SKIP_TYPES.has(fieldType(el));
    const ac = okObj ? String((el.getAttribute && el.getAttribute("autocomplete")) || el.autocomplete || "").toLowerCase() : "";
    const not_sensitive_ac = !ac.includes("cc-") && !ac.includes("password");
    const not_no_persist = okObj && !(el.hasAttribute && el.hasAttribute("data-no-persist")) && !(el.dataset && Object.prototype.hasOwnProperty.call(el.dataset, "noPersist"));
    const k = stepRel("skip_field", { is_field_tag, not_skip_type, not_sensitive_ac, not_no_persist });
    return k ? k !== "persist" : !(is_field_tag && not_skip_type && not_sensitive_ac && not_no_persist);
  }

  function capturePageState(doc, win) {
    const rawY = win && typeof win.scrollY === "number" ? win.scrollY : 0;
    const scrollY = Number.isFinite(rawY) && rawY >= 0 ? rawY : 0;
    const fields = [];
    const nodes = doc && typeof doc.querySelectorAll === "function" ? doc.querySelectorAll("input, textarea, select") : [];
    for (const el of nodes) {
      if (shouldSkipField(el)) continue;
      const by = el.id ? "id" : (el.name ? "name" : "");
      if (!by) continue;
      const key = String(by === "id" ? el.id : el.name);
      const type = fieldType(el);
      if (type === "checkbox") fields.push({ by, key, kind: "checked", value: "", checked: Boolean(el.checked) });
      else if (type === "radio") { if (el.checked) fields.push({ by, key, kind: "radio", value: String(el.value ?? ""), checked: true }); }
      else fields.push({ by, key, kind: "value", value: String(el.value ?? "") });
    }
    return { v: 1, scrollY, fields };
  }

  function savePageState(storage, pathname, snapshot) {
    try {
      if (!storage || typeof storage.setItem !== "function") return false;
      storage.setItem(stateStorageKey(pathname), JSON.stringify(snapshot));
      return true;
    } catch { return false; }
  }

  function restorePageState(doc, win, storage) {
    const key = stateStorageKey((win && win.location && win.location.pathname) || "/");
    let raw = null;
    try { raw = storage && typeof storage.getItem === "function" ? storage.getItem(key) : null; } catch { return false; }
    if (!raw) return false;
    try { if (storage && typeof storage.removeItem === "function") storage.removeItem(key); } catch { /* ignore */ }
    let snap = null;
    try { snap = JSON.parse(raw); } catch { return false; }
    if (!snap || snap.v !== 1 || !Array.isArray(snap.fields)) return false;
    const nodes = doc && typeof doc.querySelectorAll === "function" ? Array.from(doc.querySelectorAll("input, textarea, select")) : [];
    for (const entry of snap.fields) {
      if (!entry || (entry.by !== "id" && entry.by !== "name") || typeof entry.key !== "string") continue;
      for (const el of nodes) {
        if (shouldSkipField(el)) continue;
        if ((entry.by === "id" ? el.id : el.name) !== entry.key) continue;
        if (entry.kind === "checked") el.checked = Boolean(entry.checked);
        else if (entry.kind === "radio") el.checked = String(el.value ?? "") === String(entry.value ?? "");
        else el.value = String(entry.value ?? "");
      }
    }
    if (typeof snap.scrollY === "number" && Number.isFinite(snap.scrollY) && snap.scrollY > 0 && win && typeof win.scrollTo === "function") {
      const reduced = Boolean(win.matchMedia && win.matchMedia("(prefers-reduced-motion: reduce)").matches);
      win.scrollTo({ top: snap.scrollY, left: 0, behavior: reduced ? "auto" : "smooth" });
    }
    return true;
  }

  function readAckIds(storage) {
    try {
      const raw = storage && typeof storage.getItem === "function" ? storage.getItem(RELEASE_ACK_KEY) : null;
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter(v => typeof v === "string" && v.length > 0) : [];
    } catch { return []; }
  }

  function rememberAckId(storage, releaseId) {
    try {
      if (!storage || typeof storage.setItem !== "function" || !releaseId) return;
      const next = readAckIds(storage).filter(id => id !== releaseId);
      next.push(releaseId);
      storage.setItem(RELEASE_ACK_KEY, JSON.stringify(next.slice(-8)));
    } catch { /* ignore */ }
  }

  const api = { RELEASE_STATE_PREFIX, RELEASE_ACK_KEY, parseReleaseNotice, stateStorageKey, shouldSkipField, capturePageState, savePageState, restorePageState, readAckIds, rememberAckId };
  global.HindsightReleaseState = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
