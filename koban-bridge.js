/* Fail-silent bridge wiring Koban site + game WASM bundles into Hindsight is 2020. */
(function (global) {
  "use strict";

  const SITE_WASM_URL = "./koban-shell/hindsight_site.wasm";
  const GAME_WASM_URL = "./minted/hindsight_game/hindsight_game.wasm";
  const THEME_CSS_URL = "./minted/hindsight_theme/hindsight_theme.css";
  const SITE_STATES = Object.freeze(["Play", "Archive"]);
  const GAME_STATES = Object.freeze(["ready", "playing", "won"]);
  const SITE_EVENTS = Object.freeze({ reset: 1, step: 0 });
  const GAME_EVENTS = Object.freeze({ reset: 0, step: 1 });
  const EVENTS = GAME_EVENTS;

  function createWasmBridge(opts = {}) {
    const wasmUrl = opts.wasmUrl || GAME_WASM_URL;
    const states = opts.states || GAME_STATES;
    const events = opts.events || GAME_EVENTS;
    const fetchImpl = opts.fetchImpl || (typeof global.fetch === "function" ? global.fetch.bind(global) : null);
    const instantiateImpl = opts.instantiateImpl || (typeof global.WebAssembly === "object" ? global.WebAssembly.instantiate.bind(global.WebAssembly) : null);
    let exportsApi = null;
    let stateCode = 0;

    const getState = () => stateCode;
    const getStateName = () => states[stateCode] || String(stateCode);
    const syncElement = el => {
      if (el && el.dataset) el.dataset.kbnState = getStateName();
      return getStateName();
    };

    async function load() {
      if (exportsApi) return true;
      if (!fetchImpl || !instantiateImpl) return false;
      try {
        const res = await fetchImpl(wasmUrl);
        if (!res || (typeof res.ok === "boolean" && !res.ok)) return false;
        const result = await instantiateImpl(await res.arrayBuffer(), {});
        const inst = result && result.instance ? result.instance : result;
        exportsApi = inst && inst.exports ? inst.exports : null;
        if (exportsApi && typeof exportsApi.initial === "function") stateCode = Number(exportsApi.initial()) || 0;
        return Boolean(exportsApi);
      } catch (_err) {
        return false;
      }
    }

    function send(eventCode) {
      if (exportsApi && typeof exportsApi.step === "function") stateCode = Number(exportsApi.step(stateCode, eventCode)) || 0;
      else if (eventCode === events.reset) stateCode = 0;
      else if (eventCode === events.step) stateCode = (stateCode + 1) % states.length;
      return stateCode;
    }

    return { wasmUrl, load, getState, getStateName, step: () => send(events.step), reset: () => send(events.reset), syncElement };
  }

  function autoMount(doc = global.document) {
    if (!doc || typeof doc.querySelector !== "function") return null;
    const host = doc.querySelector('[data-kbn-machine="hindsight_game"]');
    if (!host) return null;
    const game = createWasmBridge({ wasmUrl: GAME_WASM_URL, states: GAME_STATES, events: GAME_EVENTS });
    const site = createWasmBridge({ wasmUrl: SITE_WASM_URL, states: SITE_STATES, events: SITE_EVENTS });
    game.syncElement(host);
    void game.load().then(() => game.syncElement(host));
    void site.load();
    return { game, site };
  }

  const api = { SITE_WASM_URL, GAME_WASM_URL, THEME_CSS_URL, SITE_STATES, GAME_STATES, SITE_EVENTS, GAME_EVENTS, EVENTS, createWasmBridge, autoMount };
  global.HindsightKoban = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (global.document && !global.__HINDSIGHT_NO_AUTO__) autoMount(global.document);
})(typeof window !== "undefined" ? window : globalThis);
