/* Shared Glassview Theme Engine — Ivory Light, Dark, Aurora */
(() => {
  "use strict";

  const STORAGE_KEY = "gv.theme";
  const THEMES = [
    { id: "ivory", label: "Ivory Light", short: "Ivory", scheme: "light", metaColor: "#f5f2ea", swatch: "#f5f2ea", dot: "#057857" },
    { id: "dark", label: "Dark", short: "Dark", scheme: "dark", metaColor: "#0b1117", swatch: "#121a23", dot: "#14b8a6" },
    { id: "aurora", label: "Aurora", short: "Aurora", scheme: "dark", metaColor: "#06131f", swatch: "linear-gradient(135deg,#082032,#0e7490 55%,#10b981)", dot: "#2dd4bf" },
  ];
  const VALID = new Set(THEMES.map((t) => t.id));

  function getStored() {
    try {
      const v = localStorage.getItem(STORAGE_KEY);
      if (v && VALID.has(v)) return v;
    } catch { /* ignore storage restrictions */ }
    return "ivory";
  }

  function getTheme() {
    const attr = document.documentElement.getAttribute("data-theme");
    return attr && VALID.has(attr) ? attr : getStored();
  }

  function getMeta(id) {
    return THEMES.find((t) => t.id === id) || THEMES[0];
  }

  function syncMeta(id) {
    const meta = getMeta(id);
    let cs = document.querySelector('meta[name="color-scheme"]');
    if (!cs) {
      cs = document.createElement("meta");
      cs.name = "color-scheme";
      document.head.appendChild(cs);
    }
    cs.content = meta.scheme;

    let tc = document.querySelector('meta[name="theme-color"]');
    if (!tc) {
      tc = document.createElement("meta");
      tc.name = "theme-color";
      document.head.appendChild(tc);
    }
    tc.content = meta.metaColor;
  }

  function updateSwitchers(id) {
    document.querySelectorAll(".gv-theme-switcher").forEach((wrap) => {
      wrap.querySelectorAll("button[data-gv-theme]").forEach((btn) => {
        const active = btn.dataset.gvTheme === id;
        btn.setAttribute("aria-pressed", active ? "true" : "false");
        btn.classList.toggle("active", active);
      });
    });
    document.querySelectorAll("select.gv-theme-select").forEach((sel) => {
      if (sel.value !== id) sel.value = id;
    });
  }

  function applyTheme(id, persist = true) {
    const next = VALID.has(id) ? id : "ivory";
    document.documentElement.setAttribute("data-theme", next);
    syncMeta(next);
    if (persist) {
      try { localStorage.setItem(STORAGE_KEY, next); } catch { /* ignore */ }
    }
    updateSwitchers(next);
    window.dispatchEvent(new CustomEvent("gv:themechange", { detail: { theme: next, meta: getMeta(next) } }));
    return next;
  }

  function chartPalette(id = getTheme()) {
    if (id === "dark") {
      return {
        theme: "dark",
        bg: "#0e151d",
        bgSolid: "#0e151d",
        panel: "#121a23",
        border: "rgba(226,232,240,0.10)",
        grid: "rgba(148,163,184,0.08)",
        axis: "#94a3b8",
        axisLine: "rgba(148,163,184,0.18)",
        text: "#f1f5f9",
        muted: "#94a3b8",
        extShade: "rgba(255,255,255,0.035)",
        up: "#10b981",
        upBorder: "#34d399",
        down: "#f43f5e",
        downBorder: "#fb7185",
        volUp: "rgba(16,185,129,0.30)",
        volDown: "rgba(244,63,94,0.28)",
        ema10: "#38bdf8",
        ema21: "#fbbf24",
        ema50: "#818cf8",
        ema200: "#fb7185",
        c512Up: "rgba(16,185,129,0.24)",
        c512Dn: "rgba(244,63,94,0.22)",
        c89Up: "rgba(45,212,191,0.22)",
        c89Dn: "rgba(251,191,36,0.20)",
        c3450Up: "rgba(56,189,248,0.19)",
        c3450Dn: "rgba(251,146,60,0.18)",
        rLine: "#fb7185",
        sLine: "#34d399",
        callWall: "#60a5fa",
        putWall: "#f472b6",
        flip: "#fbbf24",
        crosshair: "rgba(45,212,191,0.50)",
        crossLabelBg: "#1e293b",
        priceLine: "rgba(241,245,249,0.45)",
      };
    }
    if (id === "aurora") {
      return {
        theme: "aurora",
        bg: "rgba(7,22,36,0.72)",
        bgSolid: "#071624",
        panel: "rgba(11,29,44,0.68)",
        border: "rgba(125,211,252,0.18)",
        grid: "rgba(125,211,252,0.08)",
        axis: "#93c5db",
        axisLine: "rgba(125,211,252,0.20)",
        text: "#ecfeff",
        muted: "#7da6c2",
        extShade: "rgba(94,234,212,0.045)",
        up: "#2dd4bf",
        upBorder: "#5eead4",
        down: "#fb7185",
        downBorder: "#fda4af",
        volUp: "rgba(45,212,191,0.32)",
        volDown: "rgba(251,113,133,0.28)",
        ema10: "#38bdf8",
        ema21: "#fcd34d",
        ema50: "#a5b4fc",
        ema200: "#fb7185",
        c512Up: "rgba(45,212,191,0.25)",
        c512Dn: "rgba(251,113,133,0.22)",
        c89Up: "rgba(52,211,153,0.24)",
        c89Dn: "rgba(252,211,77,0.20)",
        c3450Up: "rgba(56,189,248,0.21)",
        c3450Dn: "rgba(251,146,60,0.19)",
        rLine: "#fda4af",
        sLine: "#5eead4",
        callWall: "#38bdf8",
        putWall: "#f472b6",
        flip: "#fcd34d",
        crosshair: "rgba(94,234,212,0.55)",
        crossLabelBg: "#0c2d42",
        priceLine: "rgba(236,254,255,0.45)",
      };
    }
    return {
      theme: "ivory",
      bg: "#fdfbf6",
      bgSolid: "#fdfbf6",
      panel: "#fffdf8",
      border: "rgba(44,35,20,0.11)",
      grid: "rgba(44,35,20,0.065)",
      axis: "#5c5548",
      axisLine: "rgba(44,35,20,0.15)",
      text: "#1c1914",
      muted: "#696152",
      extShade: "rgba(44,35,20,0.045)",
      up: "#08835a",
      upBorder: "#056a49",
      down: "#cf264c",
      downBorder: "#aa1b3b",
      volUp: "rgba(8,131,90,0.28)",
      volDown: "rgba(207,38,76,0.25)",
      ema10: "#0284c7",
      ema21: "#c26d1f",
      ema50: "#4338ca",
      ema200: "#be123c",
      c512Up: "rgba(8,131,90,0.22)",
      c512Dn: "rgba(207,38,76,0.19)",
      c89Up: "rgba(15,118,110,0.20)",
      c89Dn: "rgba(217,119,6,0.18)",
      c3450Up: "rgba(37,99,235,0.16)",
      c3450Dn: "rgba(217,119,6,0.18)",
      rLine: "#c81e45",
      sLine: "#047857",
      callWall: "#1d4ed8",
      putWall: "#be123c",
      flip: "#b45309",
      crosshair: "rgba(5,120,87,0.45)",
      crossLabelBg: "#1c1914",
      priceLine: "rgba(28,25,20,0.42)",
    };
  }

  function createSwitcher(compact = false) {
    const cur = getTheme();
    const wrap = document.createElement("div");
    wrap.className = "gv-theme-switcher" + (compact ? " compact" : "");
    wrap.setAttribute("role", "group");
    wrap.setAttribute("aria-label", "Color theme");
    wrap.innerHTML = THEMES.map(
      (t) =>
        `<button type="button" class="gv-theme-btn${t.id === cur ? " active" : ""}" data-gv-theme="${t.id}" aria-pressed="${t.id === cur ? "true" : "false"}" title="${t.label} theme">` +
        `<span class="gv-theme-dot" style="background:${t.swatch};--dot-accent:${t.dot}" aria-hidden="true"></span>` +
        `<span class="gv-theme-lbl">${compact ? t.short : t.label}</span>` +
        `</button>`
    ).join("");
    wrap.querySelectorAll("button[data-gv-theme]").forEach((btn) => {
      btn.addEventListener("click", () => applyTheme(btn.dataset.gvTheme));
    });
    return wrap;
  }

  function mountSwitchers() {
    document.querySelectorAll("[data-gv-theme-mount]").forEach((slot) => {
      if (slot.querySelector(".gv-theme-switcher")) return;
      slot.appendChild(createSwitcher(slot.hasAttribute("data-compact")));
    });
  }

  window.GVTheme = {
    THEMES,
    get: getTheme,
    set: applyTheme,
    meta: getMeta,
    palette: chartPalette,
    createSwitcher,
    mount: mountSwitchers,
  };

  // Initialize immediately so inline attribute stays synchronized.
  const initial = getTheme();
  document.documentElement.setAttribute("data-theme", initial);
  syncMeta(initial);

  window.addEventListener("storage", (e) => {
    if (e.key === STORAGE_KEY) applyTheme(e.newValue || "ivory", false);
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountSwitchers);
  } else {
    mountSwitchers();
  }
})();
