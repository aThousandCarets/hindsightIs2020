/* Ring-3 public status schema & fail-closed parsers for Hindsight is 2020. */
(function (global) {
  "use strict";
  const MAX_EDGE_BYTES = 32768, MAX_RAW_CHARS = 4096;
  const STATES = new Set(["operational", "degraded", "maintenance", "outage"]);
  const BANDS = new Set(["high", "medium", "early"]);
  const BUCKETS = new Set(["<1m", "1-5m", "5-15m", ">15m", "unknown"]);
  const FALLBACK_STATUS = {
    schema_v: 1, state: "unavailable", headline: "Status unavailable — live snapshot unreachable.",
    updated_epoch: null, domain: "hindsightis2020.us",
  };
  const FALLBACK_STATS = { schema_v: 1, stats: null, etas: [] };
  const FALLBACK_MILESTONES = [];
  const FALLBACK_BUILD_CRAFT = { schema_v: 1, summary: "Static build verified; live telemetry unavailable." };

  const isRec = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
  const asStr = (v, max = 160) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  const asInt = (v, min = 0, max = 9999999999) => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null;
  const stepSch = (ev, f) => { const p = global.HindsightKobanPolicies?.statusSchema; const r = p?.tryStep(p.INITIAL_STATE, ev, { ...p.defaultContext(), ...f }); return r && r.ok ? r.next : null; };
  function isJsonResponse(res) {
    const ct = (res && res.headers && res.headers.get("content-type") || "").toLowerCase();
    const is_app_json = ct.includes("application/json"), is_plus_json = ct.includes("+json");
    const k = stepSch("check_json_ct", { is_app_json, is_plus_json });
    return k ? k === "accept" : (is_app_json || is_plus_json);
  }

  function boundRawJson(payload, max = MAX_RAW_CHARS) {
    const s = JSON.stringify(payload, null, 2) || "";
    if (s.length <= max) return s;
    const suffix = "\n... [truncated]";
    return s.slice(0, Math.max(0, max - suffix.length)) + suffix;
  }

  function parsePublicStatus(raw) {
    if (!isRec(raw) || raw.schema_v !== 1) return null;
    const state = asStr(raw.state, 24), headline = asStr(raw.headline, 220), domain = asStr(raw.domain, 120);
    const updated_epoch = asInt(raw.updated_epoch, 1000000000);
    const st = stepSch("check_state", { is_operational: state === "operational", is_degraded: state === "degraded", is_maintenance: state === "maintenance", is_outage: state === "outage" });
    if (!state || (st ? st === "invalid" : !STATES.has(state)) || !headline || updated_epoch === null || !domain) return null;
    const plane_version = asInt(raw.plane_version, 1, 99) ?? undefined;
    const services_ok = asInt(raw.services_ok, 0, 999) ?? undefined;
    return { schema_v: 1, plane_version, state, headline, updated_epoch, domain, services_ok };
  }

  function parseEta(raw) {
    if (!isRec(raw)) return null;
    const id = asStr(raw.id, 64), label = asStr(raw.label, 140), band = asStr(raw.confidence_band, 24);
    const window_epoch = asInt(raw.window_epoch, 1000000000);
    return id && label && window_epoch !== null && band && BANDS.has(band) ? { id, label, window_epoch, confidence_band: band } : null;
  }

  function parsePublicStats(raw) {
    if (!isRec(raw) || raw.schema_v !== 1 || !isRec(raw.stats)) return null;
    const s = raw.stats, uptime_bp = asInt(s.uptime_bp, 0, 10000), active_projects = asInt(s.active_projects, 0, 999);
    const verified_builds_30d = asInt(s.verified_builds_30d, 0, 999999), bucket = asStr(s.median_build_bucket, 24);
    if (uptime_bp === null || active_projects === null || verified_builds_30d === null || !bucket || !BUCKETS.has(bucket)) return null;
    const etas = Array.isArray(raw.etas) ? raw.etas.slice(0, 32).map(parseEta).filter(Boolean).slice(0, 12) : [];
    const updated_epoch = asInt(raw.updated_epoch, 1000000000) ?? undefined;
    return { schema_v: 1, updated_epoch, stats: { uptime_bp, active_projects, verified_builds_30d, median_build_bucket: bucket }, etas };
  }

  function parseMilestones(raw) {
    const list = isRec(raw) && Array.isArray(raw.milestones) ? raw.milestones : Array.isArray(raw) ? raw : null;
    if (!list) return null;
    const out = [];
    for (const item of list.slice(0, 16)) {
      if (!isRec(item)) continue;
      const id = asStr(item.id, 64), title = asStr(item.title ?? item.label, 160);
      const status = asStr(item.status ?? item.state, 32) ?? undefined;
      const target_epoch = asInt(item.target_epoch, 0) ?? undefined;
      if (id && title) out.push({ id, title, status, target_epoch });
    }
    return out;
  }

  function parseBuildCraft(raw) {
    if (!isRec(raw)) return null;
    const verified_suites = asInt(raw.verified_suites, 0, 99999) ?? undefined;
    const passing_checks = asInt(raw.passing_checks, 0, 99999) ?? undefined;
    const projects = Array.isArray(raw.projects) ? raw.projects.slice(0, 32).map((p) => asStr(p, 64)).filter(Boolean).slice(0, 16) : undefined;
    const liveSummary = verified_suites !== undefined && passing_checks !== undefined ? `${passing_checks} checks passing across ${verified_suites} suites` : null;
    const summary = liveSummary ?? asStr(raw.summary ?? raw.headline, 240);
    return summary ? { schema_v: 1, summary, verified_suites, passing_checks, projects } : null;
  }

  function formatEpochUtc(epoch) {
    if (!epoch || epoch <= 0) return "Unavailable";
    const d = new Date(epoch * 1000);
    return Number.isNaN(d.getTime()) ? "Unavailable" : d.toISOString().replace("T", " ").slice(0, 16) + " UTC";
  }

  function formatBucket(bucket) {
    const k = stepSch("check_bucket", { is_lt1m: bucket === "<1m", is_1_5m: bucket === "1-5m", is_5_15m: bucket === "5-15m", is_gt15m: bucket === ">15m" });
    const map = { lt_1m: "< 1 min", b_1_5m: "1-5 min", b_5_15m: "5-15 min", gt_15m: "> 15 min", pending_bucket: "Pending" };
    if (k && map[k]) return map[k];
    if (bucket === "<1m") return "< 1 min"; if (bucket === "1-5m") return "1-5 min";
    if (bucket === "5-15m") return "5-15 min"; if (bucket === ">15m") return "> 15 min";
    return "Pending";
  }

  const api = {
    MAX_EDGE_BYTES, MAX_RAW_CHARS, STATES, BANDS, BUCKETS,
    FALLBACK_STATUS, FALLBACK_STATS, FALLBACK_MILESTONES, FALLBACK_BUILD_CRAFT,
    isJsonResponse, boundRawJson, parsePublicStatus, parsePublicStats, parseMilestones, parseBuildCraft, formatEpochUtc, formatBucket,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.HSStatusSchema = api;
})(typeof window !== "undefined" ? window : globalThis);
