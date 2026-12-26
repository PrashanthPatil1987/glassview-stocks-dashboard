/* Landing page interactive realistic terminal preview controller */
(() => {
  "use strict";

  const TICKERS = [
    { symbol: "AAPL", name: "Apple Inc. · Mega-Cap Tech", price: 349.46, chg: 0.84, s1: 342.73, r1: 354.70, call: 360.0, put: 335.0, flip: 346.5, sent: 76, label: "Bullish", shape: "breakout" },
    { symbol: "NVDA", name: "NVIDIA Corp. · Semiconductors", price: 189.20, chg: 2.14, s1: 183.40, r1: 194.80, call: 198.0, put: 180.0, flip: 186.5, sent: 82, label: "Strong Bull", shape: "pullback" },
    { symbol: "SPY", name: "SPDR S&P 500 ETF · Index", price: 597.84, chg: 0.62, s1: 593.20, r1: 601.50, call: 604.0, put: 590.0, flip: 595.5, sent: 71, label: "Bullish", shape: "breakout" },
    { symbol: "QQQ", name: "Invesco QQQ Trust · Nasdaq 100", price: 536.68, chg: 0.96, s1: 530.40, r1: 541.20, call: 545.0, put: 526.0, flip: 533.8, sent: 74, label: "Bullish", shape: "reversal" },
    { symbol: "MSFT", name: "Microsoft Corp. · Cloud & AI", price: 512.30, chg: 0.48, s1: 506.10, r1: 518.90, call: 522.0, put: 500.0, flip: 509.8, sent: 73, label: "Constructive", shape: "pullback" },
    { symbol: "TSLA", name: "Tesla Inc. · EV & Autonomy", price: 418.75, chg: -1.32, s1: 410.50, r1: 429.20, call: 435.0, put: 405.0, flip: 422.0, sent: 54, label: "Mixed", shape: "reversal" },
  ];

  const state = {
    tab: "single", // single | multi | breadth
    symbol: "AAPL",
    tf: "5m",
    hoverIdx: null,
    show: { ema10: true, ema21: true, ema50: true, ema200: true, cloud512: true, cloud89: false, cloud3450: true, vwap: true, levels: true, ext: true, volume: true },
    barsCache: new Map(),
    hitMeta: null,
  };

  const getStock = (sym) => TICKERS.find((t) => t.symbol === sym) || TICKERS[0];

  function getBars(stock, tf = state.tf, count = 136) {
    const key = `${stock.symbol}:${tf}:${count}`;
    if (!state.barsCache.has(key)) {
      state.barsCache.set(
        key,
        window.GVChart.generateBars({
          symbol: stock.symbol,
          tf,
          price: stock.price,
          changePct: stock.chg,
          count,
          trendShape: stock.shape,
        })
      );
    }
    return state.barsCache.get(key);
  }

  function levelSpecs(stock) {
    const P = window.GVChart.getPalette();
    // Same format as the app: Call Wall, GEX Flip, Put Wall (zone, labelled line, axis tag).
    return [
      { price: stock.call, label: "Call Wall", tag: "CW", color: P.callWall, style: "solid", width: 1.6, zone: 0.0012, axis: true, pin: true },
      { price: stock.flip, label: "GEX Flip", tag: "FLIP", color: P.flip, style: "dashed", width: 1.6, axis: true, pin: true },
      { price: stock.put, label: "Put Wall", tag: "PW", color: P.putWall, style: "solid", width: 1.6, zone: 0.0012, axis: true, pin: true },
    ];
  }

  function updateOHLCReadout(stock, bars, idx) {
    const el = document.getElementById("heroOhlc");
    if (!el || !bars.length) return;
    const i = idx != null ? idx : bars.length - 1;
    const b = bars[i];
    const prev = bars[i - 1];
    const chg = prev ? ((b.close - prev.close) / prev.close) * 100 : 0;
    const up = b.close >= b.open;
    const sess = state.tf === "1d" ? "" : b.ext ? (i < bars.length * 0.3 ? " · Pre" : " · Post") : " · RTH";
    el.innerHTML =
      `<span class="hl-time">${b.label}${sess}</span>` +
      `<span>O <b>${window.GVChart.fmtPrice(b.open)}</b></span>` +
      `<span>H <b>${window.GVChart.fmtPrice(b.high)}</b></span>` +
      `<span>L <b>${window.GVChart.fmtPrice(b.low)}</b></span>` +
      `<span>C <b class="${up ? "up" : "down"}">${window.GVChart.fmtPrice(b.close)}</b></span>` +
      `<span class="${chg >= 0 ? "up" : "down"}">${chg >= 0 ? "+" : ""}${chg.toFixed(2)}%</span>` +
      `<span>Vol <b>${window.GVChart.fmtVol(b.volume)}</b></span>`;
  }

  function renderSingle() {
    const canvas = document.getElementById("heroCanvas");
    if (!canvas || !window.GVChart) return;
    const stock = getStock(state.symbol);
    const bars = getBars(stock, state.tf, 136);

    const symEl = document.getElementById("heroSymbol");
    const nameEl = document.getElementById("heroName");
    const priceEl = document.getElementById("heroPrice");
    const chgEl = document.getElementById("heroChg");
    if (symEl) symEl.textContent = stock.symbol;
    if (nameEl) nameEl.textContent = stock.name;
    if (priceEl) priceEl.textContent = "$" + stock.price.toFixed(2);
    if (chgEl) {
      chgEl.textContent = `${stock.chg >= 0 ? "+" : ""}${stock.chg.toFixed(2)}%`;
      chgEl.className = stock.chg >= 0 ? "up" : "down";
    }

    state.hitMeta = window.GVChart.renderCandles(canvas, {
      symbol: stock.symbol,
      bars,
      levels: levelSpecs(stock),
      show: state.show,
      hoverIdx: state.hoverIdx,
      watermark: stock.symbol,
    });
    updateOHLCReadout(stock, bars, state.hoverIdx);

    // Populate snapshot watchlist on right side
    const list = document.getElementById("heroWatchlist");
    if (list) {
      list.innerHTML = TICKERS.slice(0, 5)
        .map(
          (t) =>
            `<button type="button" class="mock-row mock-row-btn${t.symbol === stock.symbol ? " active" : ""}" data-hero-sym="${t.symbol}">` +
            `<div class="mock-row-left"><strong>${t.symbol}</strong><span>${t.label} &middot; Sent ${t.sent}</span></div>` +
            `<div class="mock-row-right"><b>$${t.price.toFixed(2)}</b><small class="${t.chg >= 0 ? "up" : "down"}">${t.chg >= 0 ? "+" : ""}${t.chg.toFixed(2)}%</small></div>` +
            `</button>`
        )
        .join("");
      list.querySelectorAll("[data-hero-sym]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.symbol = btn.dataset.heroSym;
          state.hoverIdx = null;
          renderSingle();
        });
      });
    }
  }

  function renderMulti() {
    const grid = document.getElementById("heroMultiGrid");
    if (!grid || !window.GVChart) return;
    if (!grid.children.length) {
      grid.innerHTML = TICKERS.map(
        (t) =>
          `<div class="hm-tile" data-hm-sym="${t.symbol}">` +
          `<div class="hm-head">` +
          `<div><strong>${t.symbol}</strong><span class="hm-tf">${state.tf.toUpperCase()}</span></div>` +
          `<div class="hm-px"><b>$${t.price.toFixed(2)}</b><small class="${t.chg >= 0 ? "up" : "down"}">${t.chg >= 0 ? "+" : ""}${t.chg.toFixed(2)}%</small></div>` +
          `</div>` +
          `<canvas class="hm-canvas" data-canvas="${t.symbol}"></canvas>` +
          `</div>`
      ).join("");
    }
    TICKERS.forEach((t) => {
      const tile = grid.querySelector(`[data-hm-sym="${t.symbol}"]`);
      if (tile) tile.querySelector(".hm-tf").textContent = state.tf.toUpperCase();
      const canvas = grid.querySelector(`canvas[data-canvas="${t.symbol}"]`);
      const bars = getBars(t, state.tf, 90);
      window.GVChart.renderCandles(canvas, {
        symbol: t.symbol,
        bars,
        levels: levelSpecs(t).slice(0, 2),
        show: { ema10: false, ema21: true, ema50: true, ema200: false, cloud512: true, cloud89: false, cloud3450: true, vwap: true, levels: true, ext: true, volume: true },
        compact: true,
        watermark: t.symbol,
      });
    });
  }

  function renderBreadth() {
    if (!window.GVChart) return;
    const mainGauge = document.getElementById("heroBreadthGauge");
    const nyseGauge = document.getElementById("heroNyseGauge");
    const nasdaqGauge = document.getElementById("heroNasdaqGauge");
    if (mainGauge && !mainGauge.innerHTML.trim()) mainGauge.innerHTML = window.GVChart.gaugeSVG({ value: 11, size: 185 });
    if (nyseGauge && !nyseGauge.innerHTML.trim()) nyseGauge.innerHTML = window.GVChart.gaugeSVG({ value: 38, size: 116, showLabels: false });
    if (nasdaqGauge && !nasdaqGauge.innerHTML.trim()) nasdaqGauge.innerHTML = window.GVChart.gaugeSVG({ value: 41, size: 116, showLabels: false });

    const canvas = document.getElementById("heroBreadthCanvas");
    if (canvas) window.GVChart.renderBreadth(canvas, { seed: "glassview-breadth-2026" });
  }

  function renderShowcaseCards() {
    if (!window.GVChart) return;
    const sc1 = document.getElementById("showcaseSingleCanvas");
    if (sc1) {
      const nvda = getStock("NVDA");
      window.GVChart.renderCandles(sc1, {
        symbol: "NVDA",
        bars: getBars(nvda, "5m", 104),
        levels: levelSpecs(nvda).slice(0, 3),
        show: { ema10: true, ema21: true, ema50: true, ema200: false, cloud512: true, cloud89: false, cloud3450: true, vwap: true, levels: true, ext: true, volume: true },
        watermark: "NVDA",
      });
    }
    const scMulti = document.getElementById("showcaseMultiGrid");
    if (scMulti) {
      if (!scMulti.children.length) {
        scMulti.innerHTML = TICKERS.map(
          (t) => `<div class="sc-mini"><span class="sc-mini-lbl">${t.symbol}</span><canvas data-sc-sym="${t.symbol}"></canvas></div>`
        ).join("");
      }
      TICKERS.forEach((t) => {
        const c = scMulti.querySelector(`canvas[data-sc-sym="${t.symbol}"]`);
        window.GVChart.renderCandles(c, {
          symbol: t.symbol,
          bars: getBars(t, "15m", 76),
          levels: levelSpecs(t).slice(0, 1),
          show: { ema10: false, ema21: true, ema50: true, ema200: false, cloud512: true, cloud89: false, cloud3450: true, vwap: true, levels: true, ext: true, volume: false },
          compact: true,
          watermark: t.symbol,
        });
      });
    }
    const scBreadth = document.getElementById("showcaseBreadthCanvas");
    if (scBreadth) window.GVChart.renderBreadth(scBreadth, { seed: "showcase-breadth" });
  }

  function renderActive() {
    document.querySelectorAll("[data-preview-tab]").forEach((btn) => {
      const active = btn.dataset.previewTab === state.tab;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });
    document.querySelectorAll("[data-preview-pane]").forEach((pane) => {
      pane.hidden = pane.dataset.previewPane !== state.tab;
    });
    if (state.tab === "single") renderSingle();
    else if (state.tab === "multi") renderMulti();
    else renderBreadth();
    renderShowcaseCards();
  }

  function wire() {
    document.querySelectorAll("[data-preview-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.tab = btn.dataset.previewTab;
        renderActive();
      });
    });

    document.querySelectorAll("#heroTfRow button").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.tf = btn.dataset.tf;
        state.hoverIdx = null;
        document.querySelectorAll("#heroTfRow button").forEach((b) => b.classList.toggle("active", b === btn));
        renderActive();
      });
    });

    document.querySelectorAll("#heroOverlayToggles input[data-ov]").forEach((chk) => {
      chk.addEventListener("change", () => {
        state.show[chk.dataset.ov] = chk.checked;
        renderSingle();
      });
    });

    const canvas = document.getElementById("heroCanvas");
    if (canvas) {
      canvas.addEventListener("mousemove", (e) => {
        if (!state.hitMeta) return;
        const idx = state.hitMeta.idxFromClientX(e.clientX);
        if (idx !== state.hoverIdx) {
          state.hoverIdx = idx;
          renderSingle();
        }
      });
      canvas.addEventListener("mouseleave", () => {
        if (state.hoverIdx !== null) {
          state.hoverIdx = null;
          renderSingle();
        }
      });
    }

    let raf = 0;
    window.addEventListener("resize", () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(renderActive);
    });
    window.addEventListener("gv:themechange", () => renderActive());
  }

  function init() {
    if (!document.getElementById("heroCanvas")) return;
    wire();
    renderActive();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
