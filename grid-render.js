/* Accessible fog-of-war grid renderer and keyboard cell navigator (zero HTML sinks). */
(function (global) {
  "use strict";

  const KEY_DELTA = {
    ArrowUp: [-1, 0], w: [-1, 0], W: [-1, 0], ArrowDown: [1, 0], s: [1, 0], S: [1, 0],
    ArrowLeft: [0, -1], a: [0, -1], A: [0, -1], ArrowRight: [0, 1], d: [0, 1], D: [0, 1],
  };

  function nextGridIndex(size, current, key) {
    if (key === "Home") return Math.floor(current / size) * size;
    if (key === "End") return Math.floor(current / size) * size + (size - 1);
    const delta = KEY_DELTA[key];
    if (!delta) return null;
    const r = Math.floor(current / size) + delta[0], c = (current % size) + delta[1];
    return (r < 0 || r >= size || c < 0 || c >= size) ? current : r * size + c;
  }

  function classifyCell(state, idx, reachable, hPath, hSolid) {
    const f = { h_path: Boolean(hPath), h_solid: Boolean(hSolid), revealed: Boolean(state.revealed[idx]), is_start: idx === state.startIndex, reachable: Boolean(reachable), is_path: state.pathSet.has(idx), is_finish: idx === state.finishIndex };
    const pol = global.HindsightKobanPolicies?.gridCell;
    const r = pol?.tryStep(pol.INITIAL_STATE, pol.Event.Classify, { ...pol.defaultContext(), ...f });
    if (r && r.ok) return r.next;
    if (f.h_path) return "hindsight_path";
    if (f.h_solid) return "hindsight_solid";
    if (!f.revealed) return f.is_start ? "start_beacon" : (f.reachable ? "fog_reachable" : "fog");
    return !f.is_path ? "void" : (f.is_finish ? "finish" : (f.is_start ? "start_path" : "path"));
  }
  function cellGlyphAndLabel(state, idx, reachable, mask, hPath, hSolid) {
    const pos = `Row ${Math.floor(idx / state.size) + 1}, Column ${(idx % state.size) + 1}`;
    const walls = ["top", "right", "bottom", "left"].filter(d => mask[d] === "wall");
    const wallNote = walls.length ? `, walls: ${walls.join(" ")}` : "";
    const kind = classifyCell(state, idx, reachable, hPath, hSolid);
    const map = {
      hindsight_path: { glyph: "∘", label: `${pos}: Hidden path, uncovered in hindsight${wallNote}` },
      hindsight_solid: { glyph: "", label: `${pos}: Unvisited terrain, uncovered in hindsight` },
      start_beacon: { glyph: "▲", label: `${pos}: Start cell, activate to begin` },
      fog_reachable: { glyph: "•", label: `${pos}: Fog, reachable` }, fog: { glyph: "", label: `${pos}: Fog` },
      void: { glyph: "×", label: `${pos}: Void` }, finish: { glyph: "★", label: `${pos}: Finish reached${wallNote}` },
      start_path: { glyph: "▲", label: `${pos}: Start path${wallNote}` }, path: { glyph: "·", label: `${pos}: Path${wallNote}` },
    };
    return map[kind] || map.fog;
  }

  function buildGridNodes(doc, gridEl, size, onSelect, onMove) {
    while (gridEl.firstChild) gridEl.removeChild(gridEl.firstChild);
    gridEl.style.setProperty("--grid-size", String(size));
    gridEl.dataset.size = String(size);
    const cells = [];
    for (let r = 0; r < size; r += 1) {
      const rowEl = Object.assign(doc.createElement("div"), { className: "maze-row" });
      rowEl.setAttribute("role", "row");
      for (let c = 0; c < size; c += 1) {
        const idx = r * size + c;
        const btn = Object.assign(doc.createElement("button"), { type: "button", className: "maze-cell" });
        btn.setAttribute("role", "gridcell");
        btn.dataset.index = String(idx);
        const glyph = Object.assign(doc.createElement("span"), { className: "cell-glyph" });
        glyph.setAttribute("aria-hidden", "true");
        btn.append(glyph);
        btn.addEventListener("click", () => onSelect(idx));
        btn.addEventListener("keydown", e => {
          const next = nextGridIndex(size, idx, e.key);
          if (next === null) return;
          e.preventDefault();
          onMove(next);
        });
        rowEl.append(btn);
        cells.push(btn);
      }
      gridEl.append(rowEl);
    }
    return cells;
  }

  function renderGrid(gridEl, state, focusIndex, opts = {}) {
    const gameApi = opts.gameApi || global.HindsightGame, fogApi = opts.fogApi || global.HindsightFogReveal;
    const doc = opts.doc || gridEl.ownerDocument || global.document;
    const limit = typeof opts.hindsightRowLimit === "number" ? opts.hindsightRowLimit : -1;
    let cells = gridEl._cells;
    if (!cells || Number(gridEl.dataset.size) !== state.size) {
      cells = buildGridNodes(doc, gridEl, state.size, opts.onSelect || (() => {}), opts.onMove || (() => {}));
      gridEl._cells = cells;
    }
    for (let idx = 0; idx < cells.length; idx += 1) {
      const btn = cells[idx], revealed = state.revealed[idx];
      const uncovered = !revealed && limit >= 0 && Math.floor(idx / state.size) < limit;
      const isHPath = uncovered && state.pathSet.has(idx), isHSolid = uncovered && !isHPath;
      const isPath = revealed && state.pathSet.has(idx), reachable = gameApi.canReveal(state, idx);
      const mask = isHPath && fogApi ? fogApi.hindsightWallMask(state, idx) : gameApi.cellWallMask(state, idx);
      const { glyph, label } = cellGlyphAndLabel(state, idx, reachable, mask, isHPath, isHSolid);
      const cls = ["maze-cell", isHPath ? "is-hindsight-path" : isHSolid ? "is-hindsight-solid" : !revealed ? "is-fog" : (isPath ? "is-path" : "is-void")];
      if (reachable) cls.push("is-reachable");
      if (idx === state.startIndex) cls.push(revealed ? "is-start" : "is-start-beacon");
      if (isPath && idx === state.finishIndex) cls.push("is-finish");
      if (idx === state.lastIndex) cls.push("is-last");
      btn.className = cls.join(" ");
      Object.assign(btn.dataset, { wallTop: mask.top, wallRight: mask.right, wallBottom: mask.bottom, wallLeft: mask.left });
      btn.tabIndex = idx === focusIndex ? 0 : -1;
      btn.setAttribute("aria-label", label);
      btn.setAttribute("aria-disabled", reachable ? "false" : "true");
      btn.firstChild.textContent = glyph;
    }
    return cells;
  }

  const api = { nextGridIndex, renderGrid };
  global.HindsightRender = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
