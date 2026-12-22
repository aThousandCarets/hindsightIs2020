/* Main UI controller for Hindsight is 2020 static puzzle app. */
(function (global) {
  "use strict";
  const stepApp = (f) => { const p = global.HindsightKobanPolicies?.appSelect; const r = p?.tryStep(p.INITIAL_STATE, p.Event.SelectOutcome, { ...p.defaultContext(), ...f }); return r && r.ok ? r.next : null; };
  function initApp(doc = global.document, win = global) {
    const { HindsightMaze: mazeApi, HindsightGame: gameApi, HindsightRender: renderApi, HindsightShare: shareApi, HindsightPrefs: prefsApi, HindsightStreak: streakApi, HindsightShareCopy: shareCopyApi, HindsightFogReveal: fogApi } = global;
    if (!doc || !mazeApi || !gameApi || !renderApi || !shareApi || !prefsApi) return null;
    const storage = prefsApi.safeStorage(win), el = id => doc.getElementById(id);
    const streakStore = streakApi ? streakApi.createStreakStore(win) : null;
    const gridEl = el("maze-grid"), statusEl = el("hud-status"), winPanel = el("win-panel");
    const winSummary = el("win-summary"), shareMsg = el("share-msg"), newBtn = el("new-practice-btn");
    const themeBtn = el("theme-btn"), dateEl = el("puzzle-date"), rulesDialog = el("rules-dialog"), biggestCard = el("stat-biggest-card");
    const revToggle = el("reveal-toggle-btn"), revReplay = el("reveal-replay-btn");
    const stats = { moves: el("stat-moves"), par: el("stat-par"), streak: el("stat-streak"), best: el("stat-best") };
    let mode = "daily", size = 5, practiceNonce = 1, focusIndex = 0, dateKey = mazeApi.utcDateKey(), state = null;
    let biggestStreak = streakStore ? streakStore.load() : 0, runHitNewRecord = false, revealLimit = -1;
    let themeId = prefsApi.applyTheme(doc, prefsApi.loadTheme(storage), storage).id;

    const announce = msg => { if (statusEl) statusEl.textContent = msg; };
    const syncTheme = () => {
      const info = prefsApi.THEMES.find(t => t.id === themeId) || prefsApi.THEMES[0];
      if (themeBtn) { themeBtn.textContent = `Theme: ${info.label}`; themeBtn.setAttribute("aria-label", `Theme ${info.label}, activate to switch`); }
    };
    const syncControls = () => {
      for (const b of doc.querySelectorAll("[data-mode]")) b.setAttribute("aria-pressed", String(b.dataset.mode === mode));
      for (const b of doc.querySelectorAll("[data-size]")) b.setAttribute("aria-pressed", String(Number(b.dataset.size) === size));
      if (newBtn) newBtn.hidden = mode !== "practice";
      if (dateEl) dateEl.textContent = mode === "daily" ? `Daily UTC · ${dateKey}` : `Practice · Seed #${practiceNonce}`;
    };
    const paint = moveFocus => {
      const cells = renderApi.renderGrid(gridEl, state, focusIndex, { gameApi, fogApi, hindsightRowLimit: revealLimit, doc, onSelect, onMove });
      if (stats.moves) stats.moves.textContent = String(state.moves);
      if (stats.par) stats.par.textContent = String(state.par);
      if (stats.streak) stats.streak.textContent = String(state.streak);
      if (stats.best) stats.best.textContent = String(biggestStreak);
      if (biggestCard) biggestCard.dataset.record = runHitNewRecord ? "true" : "false";
      if (winPanel) winPanel.hidden = !state.won;
      if (state.won && winSummary) {
        const tag = { under: "Under Par", on: "On Par", over: "Solved" }[gameApi.parRating(state)];
        const v = state.voidHits === 1 ? "void" : "voids";
        const rec = runHitNewRecord ? `New biggest streak ${biggestStreak}!` : `Best streak ${state.bestStreak} · Biggest ${biggestStreak}`;
        winSummary.textContent = `${tag} in ${state.moves} moves (Par ${state.par}) · ${rec} · ${state.voidHits} ${v}.`;
      }
      if (moveFocus && cells[focusIndex]) cells[focusIndex].focus();
    };
    const shareCardText = () => shareApi.buildShareCard(state, { mode, dateKey, biggestStreak, isNewRecord: runHitNewRecord });
    const shareCopy = shareCopyApi && shareCopyApi.createShareCopyButton({
      button: el("share-btn"), statusEl: shareMsg, fallbackBox: el("share-fallback"),
      fallbackText: el("share-fallback-text"), getText: shareCardText, copyFn: shareApi.copyShareText, win, doc,
    });
    const reveal = fogApi?.createFogRevealController({
      win, getSize: () => size,
      onRowStep: n => { revealLimit = n; paint(false); },
      onSync: rs => fogApi.syncRevealButtons(revToggle, revReplay, rs),
      onDone: ({ instant }) => { if (!instant) announce("Full maze uncovered in hindsight."); },
    });
    const startPuzzle = () => {
      dateKey = mazeApi.utcDateKey();
      const seed = mode === "daily" ? mazeApi.dailySeed(dateKey, size) : mazeApi.practiceSeed(size, practiceNonce);
      state = gameApi.createGame(mazeApi.generateMaze(size, seed));
      focusIndex = state.startIndex; runHitNewRecord = false; revealLimit = -1; reveal?.cancel();
      if (streakStore) biggestStreak = streakStore.load();
      shareCopy ? shareCopy.reset() : (shareMsg && (shareMsg.textContent = ""));
      syncControls(); paint(false);
      announce("Find the hidden path from the glowing Start tile at the bottom to the top edge.");
    };

    function onMove(nextIdx) { focusIndex = nextIdx; paint(true); }
    function onSelect(idx) {
      focusIndex = idx;
      const res = gameApi.revealCell(state, idx), isBlocked = res.outcome === "blocked";
      if (isBlocked) {
        const bk = stepApp({ is_blocked: true, is_won: Boolean(state.won), is_win_move: false, is_path_move: false, is_new_record: false }) || (state.won ? "blocked_won" : "blocked_start");
        announce(bk === "blocked_won" ? "Maze already solved." : "Tap the Start tile first, then step onto cells adjacent to your revealed path.");
        return paint(false);
      }
      state = res.state;
      prefsApi.triggerHaptic(res.outcome, win);
      const upd = res.outcome !== "void"
        ? (streakStore ? streakStore.sync(state.bestStreak) : { biggestStreak: Math.max(biggestStreak, state.bestStreak), isNewRecord: state.bestStreak > biggestStreak })
        : { biggestStreak, isNewRecord: false };
      biggestStreak = upd.biggestStreak;
      if (upd.isNewRecord) runHitNewRecord = true;
      const kind = stepApp({ is_blocked: false, is_won: Boolean(state.won), is_win_move: res.outcome === "win", is_path_move: res.outcome === "path", is_new_record: Boolean(upd.isNewRecord) })
        || (res.outcome === "win" ? (upd.isNewRecord ? "win_record" : "win") : (res.outcome === "path" ? (upd.isNewRecord ? "path_record" : "path") : "void"));
      if (kind === "win" || kind === "win_record") {
        prefsApi.recordWin(storage, `${mode}:${size}`, state.moves, state.bestStreak);
        reveal?.start();
        const doneSuffix = reveal?.getState().settled ? " Full maze uncovered in hindsight." : "";
        announce(`Finish reached in ${state.moves} moves! ${runHitNewRecord ? `New biggest streak ${biggestStreak}!` : `Biggest streak ${biggestStreak}.`}${doneSuffix}`);
      } else announce((kind === "path" || kind === "path_record") ? `Path uncovered. Streak ${state.streak}.${kind === "path_record" ? ` New biggest streak: ${biggestStreak}!` : ""}` : "Void hit. Adjoining walls revealed in hindsight. Streak reset.");
      paint(false);
    }

    for (const b of doc.querySelectorAll("[data-mode]")) b.addEventListener("click", () => { mode = b.dataset.mode; startPuzzle(); });
    for (const b of doc.querySelectorAll("[data-size]")) b.addEventListener("click", () => { size = Number(b.dataset.size); startPuzzle(); });
    newBtn?.addEventListener("click", () => { practiceNonce += 1; startPuzzle(); });
    revToggle?.addEventListener("click", () => reveal?.toggleHidden());
    revReplay?.addEventListener("click", () => reveal?.start({ forceSweep: true }));
    themeBtn?.addEventListener("click", () => { themeId = prefsApi.applyTheme(doc, prefsApi.nextThemeId(themeId), storage).id; syncTheme(); });
    el("rules-btn")?.addEventListener("click", () => rulesDialog?.showModal?.());
    el("rules-close")?.addEventListener("click", () => rulesDialog?.close?.());
    syncTheme(); startPuzzle();
    return { getState: () => state, getBiggestStreak: () => biggestStreak, startPuzzle, getRevealState: () => reveal?.getState?.() ?? null };
  }

  global.HindsightApp = { initApp };
  if (typeof module !== "undefined" && module.exports) module.exports = { initApp };
  if (global.document && !global.__HINDSIGHT_NO_AUTO__) initApp();
})(typeof window !== "undefined" ? window : globalThis);
