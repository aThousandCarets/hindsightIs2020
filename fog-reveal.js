/* Pure 5000ms hindsight reveal timing, wall mask, and timer-safe controller (SPARK-19). */
(function (global) {
  "use strict";

  function computeRevealTiming(size, totalMs = 5000) {
    const n = Math.max(1, Math.round(Number(size) || 5));
    const total = Math.max(100, Math.round(Number(totalMs) || 5000));
    const anchorMs = Math.round(total * 0.14);
    const baseSweep = Math.max(1, Math.round(total * 0.76));
    const stepMs = Math.round(baseSweep / n);
    const settleMs = Math.max(0, total - anchorMs - n * stepMs);
    return { anchorMs, sweepMs: baseSweep, stepMs, settleMs, totalMs: total };
  }

  function shouldInstantReveal(win) {
    return Boolean(win && typeof win.matchMedia === "function" && win.matchMedia("(prefers-reduced-motion: reduce)")?.matches);
  }

  function hindsightWallMask(state, idx) {
    if (!state || !state.pathSet || !state.pathSet.has(idx)) {
      return { top: "none", right: "none", bottom: "none", left: "none" };
    }
    const n = state.size, r = Math.floor(idx / n), c = idx % n;
    return {
      top: idx === state.finishIndex ? "finish" : (r === 0 || !state.pathSet.has(idx - n) ? "wall" : "none"),
      right: c === n - 1 || !state.pathSet.has(idx + 1) ? "wall" : "none",
      bottom: idx === state.startIndex ? "start" : (r === n - 1 || !state.pathSet.has(idx + n) ? "wall" : "none"),
      left: c === 0 || !state.pathSet.has(idx - 1) ? "wall" : "none",
    };
  }

  function createFogRevealController(opts = {}) {
    const win = opts.win || global;
    const setTimeoutFn = win.setTimeout.bind(win), clearTimeoutFn = win.clearTimeout.bind(win);
    let timers = [], state = { running: false, settled: false, hiddenByUser: false, limit: -1 };
    const syncUi = () => { opts.onSync?.(state); };
    const clearTimers = () => { timers.forEach(id => clearTimeoutFn(id)); timers = []; };

    function cancel() {
      clearTimers();
      state = { running: false, settled: false, hiddenByUser: false, limit: -1 };
      syncUi();
    }

    function finishSweep(size, instant) {
      clearTimers();
      state = { running: false, settled: true, hiddenByUser: false, limit: size };
      opts.onRowStep?.(size);
      syncUi();
      opts.onDone?.({ instant, size });
    }

    function start(runOpts = {}) {
      clearTimers();
      const size = Math.max(1, Number(opts.getSize?.() || 5));
      if (!runOpts.forceSweep && shouldInstantReveal(win)) return finishSweep(size, true);
      const timing = computeRevealTiming(size, opts.totalMs);
      state = { running: true, settled: false, hiddenByUser: false, limit: 0 };
      opts.onRowStep?.(0);
      syncUi();
      timers.push(setTimeoutFn(() => {
        for (let step = 1; step <= size; step += 1) {
          timers.push(setTimeoutFn(() => {
            state = { ...state, limit: step };
            opts.onRowStep?.(step);
          }, step * timing.stepMs));
        }
        timers.push(setTimeoutFn(() => finishSweep(size, false), size * timing.stepMs + timing.settleMs));
      }, timing.anchorMs));
    }

    function skip() { finishSweep(Math.max(1, Number(opts.getSize?.() || 5)), true); }
    function toggleHidden() {
      if (state.running) return skip();
      if (!state.settled) return;
      const nextHidden = !state.hiddenByUser, size = Math.max(1, Number(opts.getSize?.() || 5));
      state = { ...state, hiddenByUser: nextHidden, limit: nextHidden ? -1 : size };
      opts.onRowStep?.(state.limit);
      syncUi();
    }
    return { start, skip, cancel, toggleHidden, getState: () => ({ ...state }) };
  }

  function syncRevealButtons(toggleBtn, replayBtn, revealState) {
    if (!toggleBtn || !replayBtn) return;
    const active = Boolean(revealState && (revealState.running || revealState.settled));
    toggleBtn.hidden = !active;
    replayBtn.hidden = !(revealState && revealState.settled);
    if (!active) return;
    if (revealState.running) {
      toggleBtn.textContent = "Skip Reveal";
      toggleBtn.setAttribute("aria-pressed", "false");
    } else {
      toggleBtn.textContent = revealState.hiddenByUser ? "Show Unprobed" : "Hide Unprobed";
      toggleBtn.setAttribute("aria-pressed", String(!revealState.hiddenByUser));
    }
  }

  const api = { computeRevealTiming, shouldInstantReveal, hindsightWallMask, createFogRevealController, syncRevealButtons };
  global.HindsightFogReveal = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
