/* Externalized FOUC theme bootstrap for Hindsight is 2020 (CSP script-src 'self'). */
(function () {
  "use strict";
  const THEME_COLORS = { basalt: "#171514", oled: "#000000", linen: "#f6f3ea" };
  try {
    const root = document.documentElement;
    const saved = localStorage.getItem("hindsight_theme_v1") || "basalt";
    const theme = Object.prototype.hasOwnProperty.call(THEME_COLORS, saved) ? saved : "basalt";
    root.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", THEME_COLORS[theme]);
  } catch (_err) {
    return;
  }
})();
