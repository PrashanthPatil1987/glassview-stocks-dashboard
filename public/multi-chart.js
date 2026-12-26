/* ==========================================================================
   Glassview Multi-Chart Wall Controller (Max 6 Charts per Screen)
   Renders up to 6 simultaneous realistic candlestick + Ripster EMA Cloud charts
   using live /api/intraday bars when available and seamless calibrated bars
   anchored to loaded stocks_data.json quotes as fallback.
   ========================================================================== */
(() => {
  "use strict";

  const MAX_CHARTS = 6;
  const STORAGE_KEY = "gv.multichart.v1";

  const PRESETS = {
    indexes: { label: "Indexes + Mega (6)", tickers: ["SPY", "QQQ", "IWM", "AAPL", "NVDA", "MSFT"] },
    mag6: { label: "Mag 6", tickers: ["AAPL", "MSFT", "NVDA", "AMZN", "GOOGL", "META"] },
    semis: { label: "Semis & AI (6)", tickers: ["NVDA", "AVGO", "AMD", "TSM", "MSFT", "PLTR"] },
  };

  const DEFAULT_QUOTES = {
    SPY: { price: 597.84, change_pct: 0.62, name: "SPDR S&P 500 ETF", levels: { s1: 593.2, r1: 601.5 }, oi: { call_wall: 605, put_wall: 590, max_pain: 596 } },
    QQQ: { price: 536.68, change_pct: 0.96, name: "Invesco QQQ Trust", levels: { s1: 530.4, r1: 541.2 }, oi: { call_wall: 545, put_wall: 526, max_pain: 534 } },
    IWM: { price: 229.15, change_pct: -0.28, name: "iShares Russell 2000", levels: { s1: 226.4, r1: 232.0 }, oi: { call_wall: 234, put_wall: 224, max_pain: 229 } },
    DIA: { price: 434.50, change_pct: 0.34, name: "SPDR Dow Jones ETF", levels: { s1: 431.0, r1: 438.2 }, oi: { call_wall: 440, put_wall: 428, max_pain: 434 } },
  };

  function loadCfg() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (parsed && Array.isArray(parsed.tickers)) {
        return {
          tickers: parsed.tickers.map(cleanSym).filter(Boolean).slice(0, MAX_CHARTS),
          layout: [1, 2, 4, 6].includes(parsed.layout) ? parsed.layout : 6,
          tf: ["1m", "5m", "10m", "15m", "1h", "1d"].includes(parsed.tf) ? parsed.tf : "5m",
          perTf: parsed.perTf || {},
          show: Object.assign(
            { cloud512: true, cloud3450: true, ema21: true, ema50: true, ema10: false, ema200: false, vwap: true, levels: true, ext: true, volume: true },
            parsed.show || {}
          ),
        };
      }
    } catch { /* ignore */ }
    return {
      tickers: ["SPY", "QQQ", "AAPL", "NVDA", "MSFT", "TSLA"],
      layout: 6,
      tf: "5m",
      perTf: {},
      show: { cloud512: true, cloud3450: true, ema21: true, ema50: true, ema10: false, ema200: false, vwap: true, levels: true, ext: true, volume: true },
    };
  }

  function cleanSym(s) {
    return String(s || "").toUpperCase().replace(/[^A-Z0-9.\-^]/g, "").slice(0, 10);
  }

  const mcState = Object.assign(loadCfg(), {
    container: null,
    barsCache: new Map(), // `${sym}:${tf}` -> { bars, isLive, fetchedAt }
    gex: new Map(), // sym -> { levels: {HVL, C1, P1, ...}, expiry } | null while loading / unavailable
    hitMetas: new Map(),
    hoverIdx: new Map(),
    view: new Map(), // sym -> { count, offset } after zoom / pan; missing = default fit
    maximized: null,
    autofit: false,
    toastTimer: null,
    active: false,
  });

  function saveCfg() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          tickers: mcState.tickers.slice(0, MAX_CHARTS),
          layout: mcState.layout,
          tf: mcState.tf,
          perTf: mcState.perTf,
          show: mcState.show,
        })
      );
    } catch { /* ignore */ }
  }

  function getStocksList() {
    if (typeof state !== "undefined" && Array.isArray(state.stocks)) return state.stocks;
    return [];
  }

  function getQuote(sym) {
    const found = getStocksList().find((s) => s.ticker === sym);
    if (found) return found;
    if (DEFAULT_QUOTES[sym]) return Object.assign({ ticker: sym }, DEFAULT_QUOTES[sym]);
    // Deterministic fallback for arbitrary user ticker
    let h = 0;
    for (let i = 0; i < sym.length; i++) h = (h * 31 + sym.charCodeAt(i)) % 10000;
    const price = 45 + (h % 360) + (h % 97) / 100;
    const chg = ((h % 600) - 240) / 100;
    return {
      ticker: sym,
      name: `${sym} Equity`,
      price: Number(price.toFixed(2)),
      change_pct: Number(chg.toFixed(2)),
      levels: { s1: Number((price * 0.98).toFixed(2)), r1: Number((price * 1.02).toFixed(2)) },
      oi: { call_wall: Number((price * 1.032).toFixed(2)), put_wall: Number((price * 0.968).toFixed(2)), max_pain: Number((price * 0.996).toFixed(2)) },
    };
  }

  function showToast(msg) {
    const el = document.getElementById("mcToast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(mcState.toastTimer);
    mcState.toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
  }

  function effectiveTf(sym) {
    return mcState.perTf[sym] || mcState.tf;
  }

  function getBars(sym, tf) {
    const key = `${sym}:${tf}`;
    if (mcState.barsCache.has(key)) return mcState.barsCache.get(key);
    const q = getQuote(sym);
    const bars = window.GVChart.generateBars({
      symbol: sym,
      tf,
      price: q.price,
      changePct: q.effective_change_pct ?? q.change_pct ?? 0.5,
      count: 112,
    });
    const entry = { bars, isLive: false, fetchedAt: Date.now() };
    mcState.barsCache.set(key, entry);
    return entry;
  }

  async function tryFetchLiveBars(sym, tf) {
    const key = `${sym}:${tf}`;
    const existing = mcState.barsCache.get(key);
    if (existing && existing.isLive && Date.now() - existing.fetchedAt < 25000) return;
    try {
      const res = await fetch(`/api/intraday?symbol=${encodeURIComponent(sym)}&tf=${encodeURIComponent(tf)}&mode=full`, {
        credentials: "same-origin",
      });
      if (!res.ok) return;
      const json = await res.json();
      if (!Array.isArray(json.bars) || json.bars.length < 15) return;
      const off = json.gmtoffset ?? -18000;
      const bars = json.bars.map(([t, o, h, l, c, v]) => {
        const lt = t + off;
        const d = new Date(lt * 1000);
        const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
        const ext = tf !== "1d" && (mins < 570 || mins >= 960);
        const label =
          tf === "1d"
            ? d.toISOString().slice(5, 10)
            : `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
        return { time: lt, label, open: o, high: h, low: l, close: c, volume: v, ext };
      });
      mcState.barsCache.set(key, {
        bars,
        isLive: true,
        fetchedAt: Date.now(),
        price: json.price ?? bars[bars.length - 1]?.close,
        prevClose: json.prev_close ?? bars[0]?.open,
      });
      if (mcState.active) paintTile(sym);
    } catch {
      // Keep calibrated fallback bars silently
    }
  }

  // Snapshot levels can be days old: drop any that sit far from where price trades now.
  function nearLevel(v, px) {
    return v > 0 && (!(px > 0) || Math.abs(v - px) / px <= 0.06);
  }

  // Live GEX Levels (same source as the Desk chart). Cached for the session; indexes like ^VIX have none.
  function fetchGex(sym) {
    if (mcState.gex.has(sym) || /^\^/.test(sym)) return;
    mcState.gex.set(sym, null);
    fetch(`/api/desk?cmd=gex&ticker=${encodeURIComponent(sym)}`, { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        const d = j && j.data;
        if (d && d.levels && (d.levels.C1 || d.levels.P1 || d.levels.HVL)) {
          mcState.gex.set(sym, { levels: d.levels, expiry: d.expiry || "" });
          if (mcState.active) paintTile(sym);
        }
      })
      .catch(() => {});
  }

  // Call Wall / GEX Flip / Put Wall in one format: a soft zone, a labelled line and a price tag on the axis.
  function gexSpecs(sym, q, px) {
    const P = window.GVChart.getPalette();
    const g = mcState.gex.get(sym);
    const L = g && g.levels;
    const cw = L ? L.C1 : q.oi?.call_wall;
    const pw = L ? L.P1 : q.oi?.put_wall;
    const flip = L ? L.HVL : null;
    const ok = (v) => v > 0 && (L || nearLevel(v, px));
    const out = [];
    // Walls first so they win when tags would overlap; then every other GEX strike, like the Desk chart.
    if (ok(cw)) out.push({ price: cw, title: "Call Wall", color: P.callWall, style: "solid", width: 1.8, zone: 0.0012, axis: true, pin: true });
    if (ok(flip)) out.push({ price: flip, title: "GEX Flip", color: P.flip, style: "dashed", width: 1.6, axis: true, pin: true });
    if (ok(pw)) out.push({ price: pw, title: "Put Wall", color: P.putWall, style: "solid", width: 1.8, zone: 0.0012, axis: true, pin: true });
    if (L) {
      Object.keys(L)
        .filter((k) => /^[CP][2-9]$/.test(k) && L[k] > 0)
        .sort()
        .forEach((k) => out.push({ price: L[k], title: `GEX ${k}`, color: k[0] === "C" ? P.callWall : P.putWall, style: "solid", width: 1, alpha: 0.45, axis: true }));
    }
    return { specs: out, cw: ok(cw) ? cw : null, pw: ok(pw) ? pw : null, flip: ok(flip) ? flip : null, live: !!L };
  }

  function paintTile(sym) {
    const tile = document.querySelector(`.mc-tile[data-mc-sym="${CSS.escape(sym)}"]`);
    if (!tile || !window.GVChart) return;
    const canvas = tile.querySelector("canvas");
    if (!canvas) return;

    const tf = effectiveTf(sym);
    const entry = getBars(sym, tf);
    const q = getQuote(sym);
    const isMax = mcState.maximized === sym;
    const hoverIdx = mcState.hoverIdx.get(sym) ?? null;

    const srcBadge = tile.querySelector(".mc-tile-src");
    if (srcBadge) {
      srcBadge.textContent = entry.isLive ? "LIVE" : "SIM";
      srcBadge.classList.toggle("live", entry.isLive);
      srcBadge.title = entry.isLive ? "Live Yahoo Finance OHLCV bars" : "Calibrated realistic OHLCV bars anchored to snapshot quote";
    }
    if (entry.isLive && entry.price != null && isFinite(entry.price)) {
      const pxEl = tile.querySelector(".mc-tile-price");
      if (pxEl) pxEl.textContent = "$" + Number(entry.price).toFixed(2);
      const chgEl = tile.querySelector(".mc-tile-chg");
      if (chgEl && entry.prevClose > 0) {
        const pct = ((entry.price - entry.prevClose) / entry.prevClose) * 100;
        chgEl.textContent = `${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%`;
        chgEl.className = `mc-tile-chg ${pct >= 0 ? "pos" : "neg"}`;
      }
    }

    const lastPx = entry.price ?? entry.bars[entry.bars.length - 1]?.close ?? q.price;
    const gx = gexSpecs(sym, q, lastPx);
    const foot = tile.querySelector(".mc-tile-foot");
    if (foot) {
      const f = (v) => (v ? "$" + Number(v).toFixed(2) : "--");
      foot.innerHTML =
        `<span class="pw" title="Put Wall: biggest put gamma, acts as support">Put Wall ${f(gx.pw)}</span>` +
        `<span class="fl" title="GEX Flip: above it dealers dampen moves, below it they amplify them">Flip ${f(gx.flip)}</span>` +
        `<span class="cw" title="Call Wall: biggest call gamma, acts as resistance">Call Wall ${f(gx.cw)}</span>`;
      foot.title = gx.live ? "Live GEX Levels" : "GEX Levels from the daily snapshot";
    }

    const meta = window.GVChart.renderCandles(canvas, {
      symbol: sym,
      bars: entry.bars,
      levels: gx.specs,
      show: mcState.show,
      compact: !isMax && mcState.layout >= 6,
      hoverIdx,
      view: mcState.view.get(sym) || null,
      watermark: sym,
    });
    if (meta) mcState.hitMetas.set(sym, meta);
    const resetBtn = tile.querySelector("[data-mc-reset]");
    if (resetBtn) resetBtn.hidden = !mcState.view.has(sym);

    // Update OHLC readout bar
    const barEl = tile.querySelector(".mc-ohlc-bar");
    if (barEl && entry.bars.length) {
      const i = hoverIdx != null ? hoverIdx : entry.bars.length - 1;
      const b = entry.bars[i];
      const prev = entry.bars[i - 1];
      const ch = prev ? ((b.close - prev.close) / prev.close) * 100 : 0;
      const up = b.close >= b.open;
      barEl.innerHTML =
        `<span>${b.label}</span>` +
        `<span>O <b>${window.GVChart.fmtPrice(b.open)}</b></span>` +
        `<span>H <b>${window.GVChart.fmtPrice(b.high)}</b></span>` +
        `<span>L <b>${window.GVChart.fmtPrice(b.low)}</b></span>` +
        `<span>C <b class="${up ? "up" : "down"}">${window.GVChart.fmtPrice(b.close)}</b></span>` +
        `<span class="${ch >= 0 ? "up" : "down"}">${ch >= 0 ? "+" : ""}${ch.toFixed(2)}%</span>` +
        `<span>Vol <b>${b.volume > 0 ? window.GVChart.fmtVol(b.volume) : b.ext ? "ext" : "--"}</b></span>`;
    }
  }

  // Put `sym` where `target` sits and shift the rest along; saved for next visit.
  function moveTicker(sym, target) {
    if (!sym || !target || sym === target) return;
    const list = mcState.tickers.filter((t) => t !== sym);
    const at = list.indexOf(target);
    const from = mcState.tickers.indexOf(sym);
    const to = mcState.tickers.indexOf(target);
    list.splice(from < to ? at + 1 : at, 0, sym);
    mcState.tickers = list;
    saveCfg();
    if (mcState.active && mcState.container) render(mcState.container);
  }

  // Drag a tile by its header (mouse, pen or touch) and drop it on another tile.
  function wireDrag(container) {
    const grid = container.querySelector("#mcGrid");
    if (!grid) return;
    let drag = null;
    const tileAt = (x, y) => {
      const el = document.elementFromPoint(x, y);
      return el && el.closest ? el.closest(".mc-tile") : null;
    };
    const clear = () => grid.querySelectorAll(".mc-drop-target").forEach((t) => t.classList.remove("mc-drop-target"));
    grid.querySelectorAll(".mc-tile-head").forEach((head) => {
      head.addEventListener("pointerdown", (e) => {
        if (e.button !== 0 || mcState.maximized || mcState.layout < 2) return;
        if (e.target.closest("button, select, input, a")) return;
        const tile = head.closest(".mc-tile");
        drag = { sym: tile.dataset.mcSym, tile, x: e.clientX, y: e.clientY, moved: false, id: e.pointerId };
        head.setPointerCapture(e.pointerId);
      });
      head.addEventListener("pointermove", (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < 6) return;
        if (!drag.moved) {
          drag.moved = true;
          drag.tile.classList.add("mc-dragging");
          grid.classList.add("mc-drag-active");
        }
        drag.tile.style.transform = `translate(${dx}px, ${dy}px)`;
        drag.tile.style.pointerEvents = "none";
        const over = tileAt(e.clientX, e.clientY);
        clear();
        if (over && over !== drag.tile) over.classList.add("mc-drop-target");
        drag.tile.style.pointerEvents = "";
        e.preventDefault();
      });
      const end = (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        const d = drag;
        drag = null;
        clear();
        grid.classList.remove("mc-drag-active");
        if (!d.moved) return;
        d.tile.style.pointerEvents = "none";
        const over = e.type === "pointerup" ? tileAt(e.clientX, e.clientY) : null;
        d.tile.style.pointerEvents = "";
        d.tile.style.transform = "";
        d.tile.classList.remove("mc-dragging");
        if (over && over !== d.tile) {
          moveTicker(d.sym, over.dataset.mcSym);
          showToast(`Moved ${d.sym}. Layout saved.`);
        }
      };
      head.addEventListener("pointerup", end);
      head.addEventListener("pointercancel", end);
    });
  }

  // Zoom a tile by factor k (<1 zooms in), keeping the bar under the cursor (or the right edge) in place.
  function zoomTile(sym, k, clientX) {
    const meta = mcState.hitMetas.get(sym);
    if (!meta) return;
    const count = Math.max(12, Math.min(meta.total, Math.round(meta.visCount * k)));
    if (count === meta.visCount) return;
    let offset = meta.offset;
    if (clientX != null) {
      const at = meta.idxFromClientX(clientX);
      if (at != null) {
        const frac = (meta.endIdx - at) / Math.max(1, meta.visCount);
        const anchorFromRight = meta.total - 1 - at;
        offset = Math.round(anchorFromRight - frac * count);
      }
    }
    offset = Math.max(0, Math.min(meta.total - count, offset));
    mcState.view.set(sym, { count, offset });
    paintTile(sym);
  }

  function resetTile(sym) {
    if (!mcState.view.has(sym)) return;
    mcState.view.delete(sym);
    paintTile(sym);
  }

  function renderAllTiles() {
    mcState.tickers.slice(0, mcState.layout).forEach((sym) => paintTile(sym));
  }

  function addTicker(raw) {
    const sym = cleanSym(raw);
    if (!sym) return false;
    if (mcState.tickers.includes(sym)) {
      showToast(`${sym} is already on the Multi-Chart Wall.`);
      return true;
    }
    if (mcState.tickers.length >= MAX_CHARTS) {
      showToast(`Maximum ${MAX_CHARTS} charts per screen. Remove one to add ${sym}.`);
      return false;
    }
    mcState.tickers.push(sym);
    if (mcState.tickers.length > mcState.layout) {
      mcState.layout = mcState.tickers.length <= 2 ? 2 : mcState.tickers.length <= 4 ? 4 : 6;
    }
    saveCfg();
    if (mcState.active) render(mcState.container);
    syncPinButtons();
    return true;
  }

  function removeTicker(sym) {
    if (mcState.maximized === sym) mcState.maximized = null;
    mcState.tickers = mcState.tickers.filter((t) => t !== sym);
    delete mcState.perTf[sym];
    saveCfg();
    if (mcState.active) render(mcState.container);
    syncPinButtons();
  }

  function syncPinButtons() {
    document.querySelectorAll("[data-pin-chart]").forEach((btn) => {
      const sym = btn.dataset.pinChart;
      const pinned = mcState.tickers.includes(sym);
      btn.classList.toggle("pinned", pinned);
      btn.textContent = pinned ? "✓ In Wall" : "+ Chart";
      btn.title = pinned ? "Remove from Multi-Chart Wall" : `Pin ${sym} to Multi-Chart Wall (max ${MAX_CHARTS})`;
    });
  }

  function render(container) {
    if (!container) return;
    mcState.container = container;
    mcState.active = true;

    const shown = mcState.tickers.slice(0, Math.min(MAX_CHARTS, mcState.layout));
    const stockChoices = Array.from(new Set([...Object.keys(DEFAULT_QUOTES), ...getStocksList().map((s) => s.ticker)])).sort();
    const full = mcState.tickers.length >= MAX_CHARTS;

    container.className = "mc-workspace" + (mcState.autofit ? " mc-autofit" : "");
    document.body.classList.toggle("mc-autofit-open", !!mcState.autofit);
    container.removeAttribute("role");
    container.removeAttribute("tabindex");
    container.removeAttribute("aria-label");

    container.innerHTML = `
      <div class="glass-panel mc-toolbar">
        <div class="mc-row">
          <div class="mc-left">
            <span class="mc-count-badge${full ? " full" : ""}" id="mcCountBadge">${mcState.tickers.length} / ${MAX_CHARTS} Charts</span>
            <form class="mc-add-form" id="mcAddForm" autocomplete="off">
              <input type="text" class="mc-add-input" id="mcAddInput" list="mcTickerList" placeholder="Add ticker…" maxlength="10" aria-label="Add chart ticker" />
              <datalist id="mcTickerList">${stockChoices.map((s) => `<option value="${s}"></option>`).join("")}</datalist>
              <button type="submit" class="btn-glass-primary" id="mcAddBtn" ${full ? 'title="Max 6 charts reached"' : ""}>+ Add</button>
            </form>
            <div class="mc-seg" role="group" aria-label="Charts per screen">
              ${[
                [1, "1×1"],
                [2, "2×1"],
                [4, "2×2 (4)"],
                [6, "3×2 (6)"],
              ]
                .map(([n, lbl]) => `<button type="button" data-mc-layout="${n}" class="${mcState.layout === n ? "active" : ""}">${lbl}</button>`)
                .join("")}
            </div>
            <div class="mc-seg" role="group" aria-label="Global timeframe">
              ${["1m", "5m", "10m", "15m", "1h", "1d"]
                .map((tf) => `<button type="button" data-mc-tf="${tf}" class="${mcState.tf === tf ? "active" : ""}">${tf === "1h" ? "1H" : tf === "1d" ? "1D" : tf}</button>`)
                .join("")}
            </div>
          </div>
          <div class="mc-right">
            ${Object.entries(PRESETS)
              .map(([k, p]) => `<button type="button" class="mc-preset-btn" data-mc-preset="${k}">${p.label}</button>`)
              .join("")}
            <button type="button" class="mc-preset-btn" data-mc-preset="top6">Top 6 Board</button>
            <button type="button" class="mc-autofit-btn${mcState.autofit ? " active" : ""}" id="mcAutofitBtn" aria-pressed="${mcState.autofit ? "true" : "false"}" title="${mcState.autofit ? "Exit Auto-Fit to Screen (Esc)" : "Auto-size charts to fit full screen"}">
              ${mcState.autofit ? "&#x2715; Exit Fit" : "&#x26F6; Auto-Fit"}
            </button>
          </div>
        </div>
        <div class="mc-row">
          <div class="mc-overlays" role="group" aria-label="Chart overlays">
            ${[
              ["cloud512", "5/12 Cloud"],
              ["cloud3450", "34/50 Cloud"],
              ["ema21", "EMA 21"],
              ["ema50", "EMA 50"],
              ["ema10", "EMA 10"],
              ["ema200", "EMA 200"],
              ["vwap", "VWAP"],
              ["levels", "GEX Levels"],
              ["volume", "Volume"],
              ["ext", "Pre/Post"],
            ]
              .map(([k, lbl]) => `<label class="mc-ov-chip"><input type="checkbox" data-mc-ov="${k}" ${mcState.show[k] ? "checked" : ""} />${lbl}</label>`)
              .join("")}
          </div>
          <span class="mc-toast" id="mcToast" role="status" aria-live="polite"></span>
        </div>
      </div>

      ${
        shown.length
          ? `<div class="mc-grid layout-${mcState.layout}" id="mcGrid">
              ${shown
                .map((sym) => {
                  const q = getQuote(sym);
                  const chg = q.effective_change_pct ?? q.change_pct ?? 0;
                  const pos = chg >= 0;
                  const tf = effectiveTf(sym);
                  const isMax = mcState.maximized === sym;
                  return `
                  <article class="mc-tile${isMax ? " maximized" : ""}" data-mc-sym="${sym}">
                    <div class="mc-tile-head">
                      <div class="mc-tile-id">
                        <span class="mc-drag" data-mc-drag="${sym}" title="Drag to move ${sym}" aria-hidden="true">&#x283F;</span>
                        <span class="mc-tile-sym">${sym}</span>
                        <span class="mc-tile-price">$${Number(q.price).toFixed(2)}</span>
                        <span class="mc-tile-chg ${pos ? "pos" : "neg"}">${pos ? "+" : ""}${Number(chg).toFixed(2)}%</span>
                        <span class="mc-tile-src">SIM</span>
                      </div>
                      <div class="mc-tile-controls">
                        <select class="mc-tf-sel" data-mc-tile-tf="${sym}" aria-label="${sym} timeframe">
                          ${["1m", "5m", "10m", "15m", "1h", "1d"].map((t) => `<option value="${t}" ${t === tf ? "selected" : ""}>${t === "1h" ? "1H" : t === "1d" ? "1D" : t}</option>`).join("")}
                        </select>
                        <button type="button" class="mc-icon-btn" data-mc-zoom="${sym}:in" title="Zoom in (or scroll on the chart)" aria-label="Zoom in ${sym}">+</button>
                        <button type="button" class="mc-icon-btn" data-mc-zoom="${sym}:out" title="Zoom out" aria-label="Zoom out ${sym}">&minus;</button>
                        <button type="button" class="mc-icon-btn" data-mc-reset="${sym}" title="Reset to fit (or double-click the chart)" aria-label="Reset ${sym} zoom" hidden>&#x27F2;</button>
                        <button type="button" class="mc-icon-btn" data-mc-detail="${sym}" title="Open deep dive modal" aria-label="Deep dive ${sym}">&#x2197;</button>
                        <button type="button" class="mc-icon-btn" data-mc-max="${sym}" title="${isMax ? "Restore grid" : "Maximize chart"}" aria-label="Maximize ${sym}">${isMax ? "&#x2750;" : "&#x26F6;"}</button>
                        <button type="button" class="mc-icon-btn danger" data-mc-remove="${sym}" title="Remove ${sym}" aria-label="Remove ${sym}">&#x2715;</button>
                      </div>
                    </div>
                    <div class="mc-ohlc-bar"></div>
                    <div class="mc-canvas-wrap"><canvas data-mc-canvas="${sym}"></canvas></div>
                    <div class="mc-tile-foot">
                      <span class="pw">Put Wall --</span>
                      <span class="fl">Flip --</span>
                      <span class="cw">Call Wall --</span>
                    </div>
                  </article>`;
                })
                .join("")}
            </div>`
          : `<div class="glass-panel empty-state">No charts pinned yet. Add up to 6 tickers above or pick a preset like <strong>Indexes + Mega (6)</strong>.</div>`
      }
    `;

    // Wire toolbar controls
    const form = container.querySelector("#mcAddForm");
    if (form) {
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const input = container.querySelector("#mcAddInput");
        if (input && addTicker(input.value)) input.value = "";
      });
    }

    container.querySelectorAll("[data-mc-layout]").forEach((btn) => {
      btn.addEventListener("click", () => {
        mcState.layout = Number(btn.dataset.mcLayout);
        mcState.maximized = null;
        saveCfg();
        render(container);
      });
    });

    container.querySelectorAll("[data-mc-tf]").forEach((btn) => {
      btn.addEventListener("click", () => {
        mcState.tf = btn.dataset.mcTf;
        mcState.perTf = {};
        mcState.view.clear();
        saveCfg();
        render(container);
      });
    });

    container.querySelectorAll("[data-mc-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.mcPreset;
        if (key === "top6") {
          const top = getStocksList().slice(0, MAX_CHARTS).map((s) => s.ticker);
          mcState.tickers = top.length ? top : PRESETS.indexes.tickers.slice();
        } else if (PRESETS[key]) {
          mcState.tickers = PRESETS[key].tickers.slice(0, MAX_CHARTS);
        }
        mcState.layout = Math.min(MAX_CHARTS, mcState.tickers.length <= 2 ? 2 : mcState.tickers.length <= 4 ? 4 : 6);
        mcState.maximized = null;
        saveCfg();
        render(container);
        syncPinButtons();
      });
    });

    container.querySelectorAll("[data-mc-ov]").forEach((chk) => {
      chk.addEventListener("change", () => {
        mcState.show[chk.dataset.mcOv] = chk.checked;
        saveCfg();
        renderAllTiles();
      });
    });

    const autofitBtn = container.querySelector("#mcAutofitBtn");
    if (autofitBtn) {
      autofitBtn.addEventListener("click", () => {
        mcState.autofit = !mcState.autofit;
        mcState.maximized = null;
        render(container);
      });
    }

    // Wire tile controls
    container.querySelectorAll("[data-mc-tile-tf]").forEach((sel) => {
      sel.addEventListener("change", () => {
        const sym = sel.dataset.mcTileTf;
        mcState.perTf[sym] = sel.value;
        mcState.view.delete(sym);
        saveCfg();
        paintTile(sym);
        tryFetchLiveBars(sym, sel.value);
      });
    });

    wireDrag(container);

    container.querySelectorAll("[data-mc-remove]").forEach((btn) => {
      btn.addEventListener("click", () => removeTicker(btn.dataset.mcRemove));
    });

    container.querySelectorAll("[data-mc-max]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sym = btn.dataset.mcMax;
        mcState.maximized = mcState.maximized === sym ? null : sym;
        render(container);
      });
    });

    container.querySelectorAll("[data-mc-detail]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sym = btn.dataset.mcDetail;
        if (typeof openModal === "function" && getStocksList().some((s) => s.ticker === sym)) {
          openModal(sym);
        } else {
          showToast(`Showing ${sym} chart — live deep-dive modal is available for Glassview 20 / Momentum tickers.`);
        }
      });
    });

    container.querySelectorAll("[data-mc-zoom]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const [sym, dir] = btn.dataset.mcZoom.split(":");
        zoomTile(sym, dir === "in" ? 1 / 1.35 : 1.35, null);
      });
    });
    container.querySelectorAll("[data-mc-reset]").forEach((btn) => {
      btn.addEventListener("click", () => resetTile(btn.dataset.mcReset));
    });

    // Chart interaction per canvas: hover crosshair, wheel / pinch zoom, drag to pan, double-click to reset
    container.querySelectorAll("canvas[data-mc-canvas]").forEach((canvas) => {
      const sym = canvas.dataset.mcCanvas;
      let pan = null;
      canvas.style.touchAction = "none";
      canvas.style.cursor = "crosshair";
      canvas.addEventListener("pointermove", (e) => {
        const meta = mcState.hitMetas.get(sym);
        if (!meta) return;
        if (pan && e.pointerId === pan.id) {
          const shift = Math.round((e.clientX - pan.x) / Math.max(1, meta.barStep));
          const offset = Math.max(0, Math.min(meta.total - meta.visCount, pan.offset + shift));
          if (offset !== meta.offset || !mcState.view.has(sym)) {
            mcState.view.set(sym, { count: meta.visCount, offset });
            mcState.hoverIdx.delete(sym);
            paintTile(sym);
          }
          return;
        }
        const idx = meta.idxFromClientX(e.clientX);
        if (idx !== mcState.hoverIdx.get(sym)) {
          mcState.hoverIdx.set(sym, idx);
          paintTile(sym);
        }
      });
      canvas.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        const meta = mcState.hitMetas.get(sym);
        if (!meta) return;
        pan = { id: e.pointerId, x: e.clientX, offset: meta.offset };
        canvas.setPointerCapture(e.pointerId);
        canvas.style.cursor = "grabbing";
      });
      const endPan = (e) => {
        if (pan && e.pointerId === pan.id) {
          pan = null;
          canvas.style.cursor = "crosshair";
        }
      };
      canvas.addEventListener("pointerup", endPan);
      canvas.addEventListener("pointercancel", endPan);
      canvas.addEventListener("pointerleave", () => {
        if (!pan && mcState.hoverIdx.has(sym)) {
          mcState.hoverIdx.delete(sym);
          paintTile(sym);
        }
      });
      canvas.addEventListener(
        "wheel",
        (e) => {
          e.preventDefault();
          if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && !e.ctrlKey) {
            const meta = mcState.hitMetas.get(sym);
            if (!meta) return;
            const shift = Math.round(-e.deltaX / Math.max(1, meta.barStep));
            const offset = Math.max(0, Math.min(meta.total - meta.visCount, meta.offset + shift));
            mcState.view.set(sym, { count: meta.visCount, offset });
            paintTile(sym);
            return;
          }
          const k = Math.exp(Math.max(-0.5, Math.min(0.5, e.deltaY * (e.ctrlKey ? 0.01 : 0.0025))));
          zoomTile(sym, k, e.clientX);
        },
        { passive: false }
      );
      canvas.addEventListener("dblclick", () => resetTile(sym));
    });

    // Draw all tiles immediately & kick off live Yahoo fetches opportunistically
    requestAnimationFrame(() => {
      renderAllTiles();
      shown.forEach((sym) => {
        tryFetchLiveBars(sym, effectiveTf(sym));
        fetchGex(sym);
      });
    });
  }

  function deactivate() {
    mcState.active = false;
    mcState.maximized = null;
    mcState.autofit = false;
    document.body.classList.remove("mc-autofit-open");
  }

  let resizeRaf = 0;
  window.addEventListener("resize", () => {
    if (!mcState.active) return;
    cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(renderAllTiles);
  });

  window.addEventListener("gv:themechange", () => {
    if (mcState.active) renderAllTiles();
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (mcState.maximized) {
        mcState.maximized = null;
        if (mcState.active && mcState.container) render(mcState.container);
      } else if (mcState.autofit) {
        mcState.autofit = false;
        if (mcState.active && mcState.container) render(mcState.container);
      }
    }
  });

  window.GVMultiChart = {
    MAX_CHARTS,
    render,
    deactivate,
    add: addTicker,
    remove: removeTicker,
    has: (sym) => mcState.tickers.includes(cleanSym(sym)),
    toggle(sym) {
      if (mcState.tickers.includes(cleanSym(sym))) {
        removeTicker(cleanSym(sym));
        return false;
      }
      return addTicker(sym);
    },
    syncPinButtons,
    list: () => mcState.tickers.slice(),
  };
})();
