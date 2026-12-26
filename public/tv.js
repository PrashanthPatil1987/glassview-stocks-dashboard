/* Glassview Desk: live chart (TradingView Lightweight Charts) with EMA Clouds and GEX Levels drawn on it. */
(() => {
  "use strict";
  const LIB = "https://unpkg.com/lightweight-charts@5.4.0/dist/lightweight-charts.standalone.production.js";
  const MARKET = ["SPY", "QQQ", "IWM", "DIA"];
  const TICKER_PAGES = ["analyze", "daytrade", "news", "catalysts", "insiders"];
  const MARKET_PAGES = ["overview", "breadth", "sectors", "stockbee"];
  const TFS = [["1m", "1m"], ["5m", "5m"], ["10m", "10m"], ["15m", "15m"], ["1h", "1h"], ["1d", "1D"]];
  const POLL = { "1m": 10000, "5m": 15000, "10m": 15000, "15m": 15000, "1h": 30000, "1d": 60000 };
  const EMAS = [["ema9", 9, "#0284c7", "EMA 9"], ["ema21", 21, "#d97706", "EMA 21"], ["ema50", 50, "#7c3aed", "EMA 50"], ["ema200", 200, "#e11d48", "EMA 200"]];
  const CLOUDS = [["c512", 5, 12, "rgba(16,185,129,0.22)", "rgba(244,63,94,0.2)", "Cloud 5/12"],
    ["c3450", 34, 50, "rgba(14,165,233,0.18)", "rgba(249,115,22,0.18)", "Cloud 34/50"]];
  const LS = { get: (k, d) => { try { return JSON.parse(localStorage.getItem("gv.lc." + k)) ?? d; } catch { return d; } },
    set: (k, v) => localStorage.setItem("gv.lc." + k, JSON.stringify(v)) };
  const vis = Object.assign({ ema9: false, ema21: true, ema50: true, ema200: true, vwap: true, c512: true, c3450: true, gex: true, gex2: false, sweeps: true, ext: true }, LS.get("vis", {}));
  // Session VWAP: resets each trading day and uses regular-session bars (Yahoo sends no volume outside them).
  function vwapSeries(bars) {
    let day = null, pv = 0, vol = 0;
    return bars.map((b) => {
      const d = Math.floor(b.time / 86400);
      if (d !== day) { day = d; pv = 0; vol = 0; }
      if (b.volume > 0) { pv += ((b.high + b.low + b.close) / 3) * b.volume; vol += b.volume; }
      return vol > 0 && !b.ext && b.volume > 0 ? pv / vol : null;
    });
  }

  const css = `#tvPanel{margin:0 0 4px;padding:16px 24px 0;max-width:1480px;width:100%;box-sizing:border-box}#tvPanel[hidden]{display:none}
#tvPanel .lcbar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:8px}
#tvPanel .lcbar b{font-size:13px;margin-right:4px}#tvPanel .sp{flex:1}
#tvPanel .chip{border:1px solid rgba(15,23,42,.14);background:#fff;font-weight:600;color:#334155;border-radius:999px;padding:4px 11px;font:inherit;font-size:12px;cursor:pointer;user-select:none}
#tvPanel .chip.on{background:#0f766e;color:#fff;border-color:#0f766e}
#tvPanel .chip input{margin:0 5px 0 0;vertical-align:-1px}
#tvPanel .sep{width:1px;height:18px;background:rgba(15,23,42,.12);margin:0 4px}
#tvPanel .lcbox{position:relative;height:560px;border-radius:14px;overflow:hidden;border:1px solid var(--line,rgba(15,23,42,.09));background:var(--gv-chart-bg,#fbfcfc);box-shadow:0 1px 2px rgba(15,23,42,.04),0 10px 24px -16px rgba(15,23,42,.14)}
#tvPanel .lcchart{position:absolute;inset:0}
#tvPanel .lcohlc{position:absolute;left:12px;top:8px;z-index:3;font-size:12px;display:flex;gap:10px;flex-wrap:wrap;pointer-events:none;color:var(--muted,#475569)}
#tvPanel .lcohlc .up{color:#047857}#tvPanel .lcohlc .down{color:#be123c}
#tvPanel .lcstat{position:absolute;left:12px;top:28px;z-index:3;font-size:11px;opacity:.75;pointer-events:none}
#tvPanel.fs{position:fixed;inset:0;z-index:1000;max-width:none;margin:0;padding:12px 16px;background:var(--bg,#f2f5f5);color:var(--text,#0f172a);overflow:auto}
#tvPanel.fs .lcbox{height:calc(100vh - 130px)}
body.lc-fs{overflow:hidden}
#tvPanel .lcnote{font-size:11px;opacity:.6;margin-top:6px}
#tvPanel .lcnote a{color:inherit}
@media (max-width:760px){#tvPanel{padding:12px 16px 0}#tvPanel .lcbox{height:440px}#tvPanel.fs .lcbox{height:calc(100vh - 170px)}}`;
  const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
  const panel = document.createElement("section"); panel.id = "tvPanel"; panel.hidden = true;
  const view = document.getElementById("view"); view.parentNode.insertBefore(panel, view);

  const clean = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9.^=-]/g, "").slice(0, 15);
  const yahooSym = (s) => ({ VIX: "^VIX", SPX: "^GSPC", NDX: "^NDX", DJI: "^DJI" }[s] || s);
  const fmt = (v) => (v == null ? "--" : v >= 1000 ? v.toFixed(1) : v.toFixed(2));
  const kfmt = (v) => (v >= 1e6 ? (v / 1e6).toFixed(2) + "M" : v >= 1e3 ? (v / 1e3).toFixed(1) + "K" : String(v || 0));
  const S = { chart: null, candles: null, volume: null, lines: {}, clouds: {}, shade: null, gexLines: [], bars: [], sym: null,
    tf: LS.get("tf", "15m"), off: -18000, timer: null, req: 0, gex: {}, key: "", hidden: LS.get("hidden", false) };

  let libP = null;
  const loadLib = () => libP || (libP = new Promise((ok, bad) => {
    if (window.LightweightCharts) return ok(window.LightweightCharts);
    const s = document.createElement("script"); s.src = LIB; s.onload = () => ok(window.LightweightCharts);
    s.onerror = () => { libP = null; bad(new Error("Chart library didn't load")); }; document.head.appendChild(s);
  }));

  function ema(vals, n) {
    const out = new Array(vals.length).fill(null);
    if (vals.length < n) return out;
    const k = 2 / (n + 1); let e = 0;
    for (let i = 0; i < n; i++) e += vals[i];
    e /= n; out[n - 1] = e;
    for (let i = n; i < vals.length; i++) { e = vals[i] * k + e * (1 - k); out[i] = e; }
    return out;
  }
  const isExt = (t) => { const d = new Date(t * 1000), m = d.getUTCHours() * 60 + d.getUTCMinutes(); return m < 570 || m >= 960; };

  // Filled band between a fast and slow EMA, coloured by which is on top.
  class Cloud {
    constructor(up, down) { this.up = up; this.down = down; this.pts = []; this.visible = true; }
    attached(p) { this.chart = p.chart; this.series = p.series; this.req = p.requestUpdate; }
    detached() { this.chart = null; }
    setData(p) { this.pts = p; this.req && this.req(); }
    updateAllViews() {}
    paneViews() {
      const me = this;
      return [{ zOrder: () => "bottom", renderer: () => ({ draw(target) {
        if (!me.visible || !me.chart || me.pts.length < 2) return;
        const ts = me.chart.timeScale(), r = ts.getVisibleLogicalRange();
        const from = r ? Math.max(0, Math.floor(r.from) - 2) : 0, to = r ? Math.min(me.pts.length - 1, Math.ceil(r.to) + 2) : me.pts.length - 1;
        target.useBitmapCoordinateSpace(({ context: c, horizontalPixelRatio: hx, verticalPixelRatio: vy }) => {
          let run = [], upNow = null;
          const flush = () => {
            if (run.length > 1) {
              c.beginPath(); run.forEach((p, i) => (i ? c.lineTo(p.x * hx, p.f * vy) : c.moveTo(p.x * hx, p.f * vy)));
              for (let i = run.length - 1; i >= 0; i--) c.lineTo(run[i].x * hx, run[i].s * vy);
              c.closePath(); c.fillStyle = upNow ? me.up : me.down; c.fill();
            }
          };
          for (let i = from; i <= to; i++) {
            const p = me.pts[i];
            if (!p || p.f == null || p.s == null) { flush(); run = []; upNow = null; continue; }
            const x = ts.logicalToCoordinate(i), f = me.series.priceToCoordinate(p.f), s = me.series.priceToCoordinate(p.s);
            if (x == null || f == null || s == null) continue;
            const up = p.f >= p.s;
            if (upNow !== null && up !== upNow) { const q = { x, f, s }; run.push(q); flush(); run = [q]; } else run.push({ x, f, s });
            upNow = up;
          }
          flush();
        });
      } }) }];
    }
  }
  // Light grey shading behind pre- and post-market bars.
  class Shade {
    constructor() { this.flags = []; this.visible = true; }
    attached(p) { this.chart = p.chart; this.req = p.requestUpdate; }
    detached() { this.chart = null; }
    setData(f) { this.flags = f; this.req && this.req(); }
    updateAllViews() {}
    paneViews() {
      const me = this;
      return [{ zOrder: () => "bottom", renderer: () => ({ draw(target) {
        if (!me.visible || !me.chart || !me.flags.length) return;
        const ts = me.chart.timeScale(), half = Math.max(1, ts.options().barSpacing / 2), r = ts.getVisibleLogicalRange();
        const from = r ? Math.max(0, Math.floor(r.from)) : 0, to = r ? Math.min(me.flags.length - 1, Math.ceil(r.to)) : me.flags.length - 1;
        target.useBitmapCoordinateSpace(({ context: c, bitmapSize: b, horizontalPixelRatio: hx }) => {
          c.fillStyle = "rgba(14,28,25,0.035)";
          for (let i = from; i <= to; i++) {
            if (!me.flags[i]) continue;
            const x = ts.logicalToCoordinate(i);
            if (x != null) c.fillRect(Math.floor((x - half) * hx), 0, Math.ceil(2 * half * hx) + 1, b.height);
          }
        });
      } }) }];
    }
  }

  function build(LW) {
    const box = panel.querySelector(".lcchart");
    S.chart = LW.createChart(box, {
      autoSize: true,
      layout: { background: { type: "solid", color: "transparent" }, textColor: "#4b5f5a", fontSize: 11, attributionLogo: true,
        fontFamily: 'Manrope, -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif' },
      grid: { vertLines: { color: "rgba(14,28,25,0.06)" }, horzLines: { color: "rgba(14,28,25,0.06)" } },
      rightPriceScale: { borderColor: "rgba(14,28,25,0.14)", scaleMargins: { top: 0.08, bottom: 0.18 } },
      timeScale: { borderColor: "rgba(14,28,25,0.14)", timeVisible: true, secondsVisible: false, rightOffset: 8 },
      crosshair: { mode: LW.CrosshairMode.Normal },
      localization: { priceFormatter: fmt },
    });
    S.candles = S.chart.addSeries(LW.CandlestickSeries, { upColor: "#14a06f", downColor: "#d6405b", borderUpColor: "#0f8a5f",
      borderDownColor: "#c8324d", wickUpColor: "rgba(15,138,95,0.9)", wickDownColor: "rgba(200,50,77,0.9)",
      // Keep a nearby Call Wall, GEX Flip and Put Wall in view (within 1.5% of the last price).
      autoscaleInfoProvider: (orig) => {
        const r = orig();
        const c = S.bars.length ? S.bars[S.bars.length - 1].close : 0;
        if (!r || !r.priceRange || !c || !S.wallPx) return r;
        S.wallPx.forEach((p) => {
          if (Math.abs(p - c) / c < 0.015) {
            r.priceRange.minValue = Math.min(r.priceRange.minValue, p - c * 0.004);
            r.priceRange.maxValue = Math.max(r.priceRange.maxValue, p + c * 0.0025);
          }
        });
        return r;
      } });
    S.volume = S.chart.addSeries(LW.HistogramSeries, { priceFormat: { type: "volume" }, priceScaleId: "vol", lastValueVisible: false, priceLineVisible: false });
    S.chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } });
    EMAS.forEach(([k, , color]) => { S.lines[k] = S.chart.addSeries(LW.LineSeries, { color, lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }); });
    S.lines.vwap = S.chart.addSeries(LW.LineSeries, { color: "#e879f9", lineWidth: 2, lineStyle: LW.LineStyle.Solid, priceLineVisible: false, lastValueVisible: false, title: "VWAP", crosshairMarkerVisible: false });
    CLOUDS.forEach(([k, , , up, down]) => { const c = new Cloud(up, down); S.candles.attachPrimitive(c); S.clouds[k] = c; });
    S.shade = new Shade(); S.candles.attachPrimitive(S.shade);
    if (window.GVGex) { S.zones = new window.GVGex.Primitive(fmt); S.candles.attachPrimitive(S.zones); }
    if (window.GVSweeps) { S.sweeps = new window.GVSweeps.Primitive(); S.candles.attachPrimitive(S.sweeps); }
    S.chart.subscribeCrosshairMove((p) => {
      const i = p && p.time != null ? S.bars.findIndex((b) => b.time === p.time) : -1;
      ohlc(i >= 0 ? i : S.bars.length - 1);
    });
    S.LW = LW;
    applyVis();
  }

  function applyVis() {
    if (!S.chart) return;
    EMAS.forEach(([k]) => S.lines[k].applyOptions({ visible: !!vis[k] }));
    S.lines.vwap.applyOptions({ visible: !!vis.vwap && S.tf !== "1d" });
    CLOUDS.forEach(([k]) => { S.clouds[k].visible = !!vis[k]; S.clouds[k].req && S.clouds[k].req(); });
    if (S.sweeps) S.sweeps.show(!!vis.sweeps);
    S.shade.visible = !!vis.ext; S.shade.req && S.shade.req();
    drawGex();
  }

  function ohlc(i) {
    const el = panel.querySelector(".lcohlc"), b = S.bars[i];
    if (!el || !b) return;
    const prev = S.bars[i - 1], ch = prev ? (b.close / prev.close - 1) * 100 : 0;
    const d = new Date(b.time * 1000), when = S.tf === "1d" ? d.toISOString().slice(0, 10) : `${d.toISOString().slice(5, 10)} ${d.toISOString().slice(11, 16)} ET`;
    const sess = S.tf === "1d" ? "" : b.ext ? (d.getUTCHours() < 12 ? " · Pre-market" : " · Post-market") : "";
    el.innerHTML = `<b>${S.sym}</b><span>${when}${sess}</span><span>O ${fmt(b.open)}</span><span>H ${fmt(b.high)}</span><span>L ${fmt(b.low)}</span>` +
      `<span class="${b.close >= b.open ? "up" : "down"}">C ${fmt(b.close)}</span><span class="${ch >= 0 ? "up" : "down"}">${ch >= 0 ? "+" : ""}${ch.toFixed(2)}%</span><span>Vol ${b.volume > 0 ? kfmt(b.volume) : "--"}</span>`;
  }

  function paint(fit) {
    const bars = S.bars;
    S.candles.setData(bars.map(({ time, open, high, low, close }) => ({ time, open, high, low, close })));
    S.volume.setData(bars.map((b) => ({ time: b.time, value: b.volume, color: b.close >= b.open ? "rgba(15,138,95,0.25)" : "rgba(200,50,77,0.25)" })));
    const closes = bars.map((b) => b.close), memo = {}, E = (n) => memo[n] || (memo[n] = ema(closes, n));
    EMAS.forEach(([k, n]) => { const e = E(n); S.lines[k].setData(bars.map((b, i) => (e[i] == null ? { time: b.time } : { time: b.time, value: e[i] }))); });
    const vw = vwapSeries(bars);
    // Hide the line through closed hours: points with no VWAP (and the first point after) get a clear colour.
    let lastV = null, gap = true;
    S.lines.vwap.setData(bars.map((b, i) => {
      if (vw[i] == null) { gap = true; return lastV == null ? { time: b.time } : { time: b.time, value: lastV, color: "rgba(0,0,0,0)" }; }
      const pt = gap ? { time: b.time, value: vw[i], color: "rgba(0,0,0,0)" } : { time: b.time, value: vw[i] };
      gap = false; lastV = vw[i]; return pt;
    }));
    CLOUDS.forEach(([k, f, s]) => { const a = E(f), c = E(s); S.clouds[k].setData(bars.map((b, i) => ({ f: a[i], s: c[i] }))); });
    S.shade.setData(bars.map((b) => b.ext));
    if (S.sweeps) S.sweeps.setData(bars, Date.now() / 1000 + S.off);
    if (fit) {
      const n = { "1m": 240, "5m": 170, "10m": 150, "15m": 140, "1h": 140, "1d": 180 }[S.tf] || 150;
      S.chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, bars.length - n), to: bars.length + 6 });
    }
    ohlc(bars.length - 1);
  }

  function status(t) { const el = panel.querySelector(".lcstat"); if (el) el.textContent = t; }
  const label = (s) => ({ REGULAR: "Live · market open", PRE: "Live · pre-market", PREPRE: "Live · pre-market", POST: "Live · after hours", POSTPOST: "Live · after hours" }[s] || "Market closed");

  async function fetchBars(mode) {
    const r = await fetch(`/api/intraday?symbol=${encodeURIComponent(yahooSym(S.sym))}&tf=${S.tf}&mode=${mode}`, { credentials: "same-origin" });
    if (!r.ok) throw new Error(`Live data unavailable (${r.status})`);
    const j = await r.json();
    S.off = j.gmtoffset ?? S.off;
    return { state: j.market_state, bars: (j.bars || []).map(([t, o, h, l, c, v]) => { const time = t + S.off;
      return { time, open: o, high: h, low: l, close: c, volume: v, ext: S.tf !== "1d" && isExt(time) }; }) };
  }

  async function full() {
    const my = ++S.req;
    status("Loading…");
    try {
      const { bars, state } = await fetchBars("full");
      if (my !== S.req) return;
      S.bars = bars; paint(true); status(label(state));
    } catch (e) { if (my === S.req) status(e.message); }
  }
  async function tail() {
    if (!S.sym || !S.chart || document.hidden || !S.bars.length || S.hidden || document.body.classList.contains("on-home")) return;
    const my = S.req;
    try {
      const { bars, state } = await fetchBars("tail");
      if (my !== S.req || !bars.length) return;
      let i = S.bars.length; while (i > 0 && S.bars[i - 1].time >= bars[0].time) i--;
      S.bars = S.bars.slice(0, i).concat(bars); paint(false); status(label(state));
    } catch { status("Reconnecting…"); }
  }

  function loadGex(sym) {
    if (S.gex[sym] !== undefined || /^\^/.test(yahooSym(sym))) return;
    S.gex[sym] = null;
    fetch(`/api/desk?cmd=gex&ticker=${encodeURIComponent(sym)}`, { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null)).then((j) => { S.gex[sym] = j && j.data ? j.data : null; if (S.sym === sym) drawGex(); })
      .catch(() => {});
  }
  function drawGex() {
    if (!S.candles || !S.LW) return;
    S.gexLines.forEach((l) => S.candles.removePriceLine(l)); S.gexLines = []; S.wallPx = [];
    const g = S.gex[S.sym];
    const note = panel.querySelector(".gexnote");
    if (note) note.textContent = g && g.levels && Object.keys(g.levels).length ? `GEX Levels${g.expiry ? " for " + g.expiry : ""}.` : "";
    const list = vis.gex && g && g.levels && window.GVGex ? window.GVGex.specs(g.levels, { secondary: !!vis.gex2 }) : [];
    if (S.zones) S.zones.setLevels(list);
    // Price tags on the axis for the primary levels; the zones themselves carry the names.
    list.filter((sp) => sp.primary).forEach((sp) => {
      S.wallPx.push(sp.price);
      S.gexLines.push(S.candles.createPriceLine({ price: sp.price, title: "", color: sp.color, lineWidth: 1, lineVisible: false, axisLabelVisible: true }));
    });
  }

  function poll() { clearInterval(S.timer); S.timer = setInterval(tail, POLL[S.tf] || 15000); }

  function shell(sym, list) {
    const chips = list.map((s) => `<button class="chip${s === sym ? " on" : ""}" data-s="${s}">${s}</button>`).join("");
    const tfs = TFS.map(([k, l]) => `<button class="chip${k === S.tf ? " on" : ""}" data-tf="${k}">${l}</button>`).join("");
    const tog = [...EMAS.map(([k, , , l]) => [k, l]), ["vwap", "VWAP"], ...CLOUDS.map((c) => [c[0], c[5]]), ["gex", "GEX Levels"], ["gex2", "Secondary GEX"], ["sweeps", "Liquidity sweeps (LS)"], ["ext", "Pre/post shading"]]
      .map(([k, l]) => `<label class="chip"><input type="checkbox" data-v="${k}" ${vis[k] ? "checked" : ""}>${l}</label>`).join("");
    panel.innerHTML = `<div class="lcbar"><b>Live chart</b>${chips}<span class="sep"></span>${tfs}<span class="sp"></span>` +
      `<button class="chip" id="lcFit" title="Reset zoom to the latest bars">⟲ Reset zoom</button><button class="chip" id="lcFull" title="Full screen (or double-click the chart). Esc to close.">${panel.classList.contains("fs") ? "✕ Exit full screen" : "⛶ Full screen"}</button><button class="chip" id="lcHide">${S.hidden ? "Show chart" : "Hide chart"}</button></div>` +
      (S.hidden ? "" : `<div class="lcbar">${tog}</div><div class="lcbox"><div class="lcchart"></div><div class="lcohlc"></div><div class="lcstat"></div></div>
      <div class="lcnote">Charting by TradingView Lightweight Charts. Bars from Yahoo, including pre- and post-market. <span class="gexnote"></span>
      <a href="https://www.tradingview.com/chart/?symbol=${encodeURIComponent(sym)}" target="_blank" rel="noopener">Open ${sym} on TradingView ↗</a></div>`);
    panel.querySelectorAll("[data-s]").forEach((b) => b.addEventListener("click", () => mount(b.dataset.s, list, true)));
    panel.querySelectorAll("[data-tf]").forEach((b) => b.addEventListener("click", () => { S.tf = b.dataset.tf; LS.set("tf", S.tf); mount(sym, list, true); }));
    panel.querySelectorAll("[data-v]").forEach((c) => c.addEventListener("change", () => { vis[c.dataset.v] = c.checked; LS.set("vis", vis); applyVis(); }));
    panel.querySelector("#lcFit").addEventListener("click", () => { if (S.chart && S.bars.length) paint(true); });
    panel.querySelector("#lcFull").addEventListener("click", () => fullScreen(!panel.classList.contains("fs")));
    const box = panel.querySelector(".lcbox"); if (box) box.addEventListener("dblclick", () => fullScreen(!panel.classList.contains("fs")));
    panel.querySelector("#lcHide").addEventListener("click", () => { S.hidden = !S.hidden; LS.set("hidden", S.hidden); mount(sym, list, true); });
  }

  function fullScreen(on) {
    panel.classList.toggle("fs", on); document.body.classList.toggle("lc-fs", on);
    const b = panel.querySelector("#lcFull"); if (b) b.textContent = on ? "✕ Exit full screen" : "⛶ Full screen";
  }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && panel.classList.contains("fs")) fullScreen(false); });

  function mount(sym, list, force) {
    const key = [sym, list.join(","), S.tf, S.hidden].join("|");
    if (!force && key === S.key) return;
    S.key = key; panel.hidden = false;
    if (S.chart) { S.chart.remove(); S.chart = null; }
    S.gexLines = []; clearInterval(S.timer); S.req++;
    S.sym = sym; S.bars = [];
    shell(sym, list);
    if (S.hidden) return;
    status("Loading…");
    loadLib().then((LW) => {
      if (S.key !== key) return;
      build(LW); loadGex(sym); full(); poll();
    }).catch((e) => status(e.message));
  }

  function hide() { fullScreen(false); panel.hidden = true; panel.innerHTML = ""; S.key = ""; clearInterval(S.timer); if (S.chart) { S.chart.remove(); S.chart = null; } }

  function update() {
    const [page = "overview", arg] = location.hash.replace(/^#\/?/, "").split("/");
    let a = ""; try { a = arg ? decodeURIComponent(arg) : ""; } catch { a = ""; }
    // Clicking a ticker always shows its live chart, even when "Hide chart" is on for the other pages.
    S.hidden = page === "charts" && !!a && !/[\s,]/.test(a) ? false : LS.get("hidden", false);
    if (page === "charts") {
      let raw = a; if (!raw) { try { raw = JSON.parse(localStorage.getItem("cw.charts")) || ""; } catch { raw = ""; } }
      const list = String(raw || "SPY,QQQ,AAPL,NVDA,MSFT,TSLA").split(/[\s,]+/).map(clean).filter(Boolean).slice(0, 6);
      return mount(list[0], list);
    }
    a = clean(a);
    if (TICKER_PAGES.includes(page) && a) return mount(a, [a]);
    if (MARKET_PAGES.includes(page) || !page) return mount(S.sym && MARKET.includes(S.sym) ? S.sym : "SPY", MARKET);
    hide();
  }
  window.addEventListener("gv:themechange", () => {
    if (!S.chart || !window.GVTheme) return;
    setTimeout(drawGex, 0);
    const P = window.GVTheme.palette();
    S.chart.applyOptions({
      layout: { textColor: P.axis },
      grid: { vertLines: { color: P.grid }, horzLines: { color: P.grid } },
      rightPriceScale: { borderColor: P.axisLine },
      timeScale: { borderColor: P.axisLine },
    });
    if (S.candles) S.candles.applyOptions({ upColor: P.up, downColor: P.down, borderUpColor: P.upBorder, borderDownColor: P.downBorder, wickUpColor: P.up, wickDownColor: P.down });
    if (S.clouds.c512) { S.clouds.c512.up = P.c512Up; S.clouds.c512.down = P.c512Dn; S.clouds.c512.req && S.clouds.c512.req(); }
    if (S.clouds.c3450) { S.clouds.c3450.up = P.c3450Up; S.clouds.c3450.down = P.c3450Dn; S.clouds.c3450.req && S.clouds.c3450.req(); }
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) tail(); });
  window.addEventListener("hashchange", update);
  update();
})();
