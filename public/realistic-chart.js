/* ==========================================================================
   Glassview Realistic Chart Engine (High-DPI Canvas)
   Renders realistic OHLC candlesticks, Ripster 5/12 & 34/50 EMA Clouds,
   EMA 10/21/50/200 lines, volume histogram, pre/post market shading,
   S/R & GEX levels, interactive crosshair, and Market Breadth gauge/area.
   ========================================================================== */
(() => {
  "use strict";

  function hashStr(s) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function computeEMA(values, period) {
    const out = new Array(values.length).fill(null);
    if (values.length < period) return out;
    const k = 2 / (period + 1);
    let sum = 0;
    for (let i = 0; i < period; i++) sum += values[i];
    let prev = sum / period;
    out[period - 1] = prev;
    for (let i = period; i < values.length; i++) {
      prev = values[i] * k + prev * (1 - k);
      out[i] = prev;
    }
    return out;
  }

  function fmtPrice(v) {
    if (v == null || !isFinite(v)) return "--";
    return v >= 1000 ? v.toFixed(1) : v.toFixed(2);
  }

  function fmtVol(v) {
    if (v >= 1e6) return (v / 1e6).toFixed(2) + "M";
    if (v >= 1e3) return (v / 1e3).toFixed(1) + "K";
    return String(Math.round(v || 0));
  }

  function getPalette() {
    if (window.GVTheme && typeof window.GVTheme.palette === "function") {
      return window.GVTheme.palette();
    }
    return {
      theme: "ivory",
      bg: "#fdfbf6",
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

  /**
   * Generate realistic OHLCV bars anchored to a target price & daily change %,
   * including pre-market and post-market shading flags for intraday timeframes.
   */
  function generateBars({
    symbol = "AAPL",
    tf = "5m",
    price = 349.46,
    changePct = 0.84,
    count = 132,
    volatility = null,
    trendShape = "auto",
  } = {}) {
    const rng = mulberry32(hashStr(`${symbol}:${tf}:${Math.round(price * 100)}`));
    const tfVol = { "1m": 0.0014, "5m": 0.0022, "10m": 0.0029, "15m": 0.0036, "1h": 0.0062, "1d": 0.0145 }[tf] || 0.0025;
    const baseVol = volatility || tfVol;
    const isDaily = tf === "1d";

    const dir = changePct >= 0 ? 1 : -1;
    const preCount = isDaily ? 0 : Math.floor(count * 0.14);
    const postCount = isDaily ? 0 : Math.floor(count * 0.10);
    const rthStart = preCount;
    const rthEnd = count - postCount - 1;

    // Shape waypoints across session so chart exhibits realistic pullback/reclaim or breakout structure
    const shapePreset =
      trendShape !== "auto"
        ? trendShape
        : hashStr(symbol) % 3 === 0
        ? "breakout"
        : hashStr(symbol) % 3 === 1
        ? "pullback"
        : "reversal";

    const targetStart = price / (1 + Math.max(-0.18, Math.min(0.24, changePct / 100)) * (isDaily ? 4.5 : 1.0));
    const closes = new Array(count);

    const gauss = () => {
      const u = Math.max(1e-6, rng());
      const v = rng();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    };

    let cur = targetStart * (1 + gauss() * baseVol * 0.6);
    for (let i = 0; i < count; i++) {
      const t = i / Math.max(1, count - 1);
      const isExt = !isDaily && (i < rthStart || i > rthEnd);

      // Regime drift curve
      let regimeBias = 0;
      if (shapePreset === "breakout") {
        if (t < 0.25) regimeBias = dir * 0.12;
        else if (t < 0.42) regimeBias = -dir * 0.16; // pullback to cloud
        else if (t < 0.68) regimeBias = dir * 0.42; // breakout leg
        else if (t < 0.80) regimeBias = -dir * 0.08; // tight flag
        else regimeBias = dir * 0.22;
      } else if (shapePreset === "pullback") {
        if (t < 0.28) regimeBias = dir * 0.34;
        else if (t < 0.56) regimeBias = -dir * 0.28; // test 34/50 cloud
        else if (t < 0.78) regimeBias = dir * 0.36; // reclaim
        else regimeBias = dir * 0.10;
      } else {
        if (t < 0.36) regimeBias = -dir * 0.26;
        else if (t < 0.50) regimeBias = dir * 0.08; // base
        else regimeBias = dir * 0.38; // trend reversal
      }

      const barVol = isExt ? baseVol * 0.55 : baseVol * (i >= rthStart && i < rthStart + 10 ? 1.45 : 1.0);
      const shock = gauss() * barVol + regimeBias * barVol * 0.85;
      cur = Math.max(price * 0.45, cur * (1 + shock));
      closes[i] = cur;
    }

    // Smoothly anchor final close to exact target price while keeping relative swings intact
    const endRaw = closes[count - 1];
    const startRaw = closes[0];
    const driftFix = (price - endRaw) / Math.max(1, count - 1);
    const bars = [];

    const nowSec = Math.floor(new Date("2026-12-24T16:35:00-05:00").getTime() / 1000);
    const stepSec = { "1m": 60, "5m": 300, "10m": 600, "15m": 900, "1h": 3600, "1d": 86400 }[tf] || 300;
    const baseTime = nowSec - (count - 1) * stepSec;

    // Generate timestamps and OHLC
    for (let i = 0; i < count; i++) {
      const tNorm = i / Math.max(1, count - 1);
      const anchoredClose = closes[i] + driftFix * i;
      const open = i === 0 ? startRaw : bars[i - 1].close;
      const isExt = !isDaily && (i < rthStart || i > rthEnd);
      const rangeScale = isExt ? baseVol * 0.48 : baseVol * (0.7 + rng() * 0.9);
      const bodyHigh = Math.max(open, anchoredClose);
      const bodyLow = Math.min(open, anchoredClose);
      const high = bodyHigh + Math.abs(gauss()) * anchoredClose * rangeScale * 0.62;
      const low = Math.max(0.01, bodyLow - Math.abs(gauss()) * anchoredClose * rangeScale * 0.62);

      // U-shaped intraday volume profile with surge on breakout bars
      const bodyRatio = Math.abs(anchoredClose - open) / Math.max(0.01, anchoredClose * baseVol);
      const uShape = isDaily ? 1.0 : 0.65 + Math.pow((tNorm - 0.52) * 2, 2) * 1.1;
      const volBase = isExt ? 140000 : 880000;
      const volume = Math.round(volBase * uShape * (0.55 + rng() * 1.05 + Math.min(2.2, bodyRatio * 0.7)));

      const ts = baseTime + i * stepSec;
      const d = new Date(ts * 1000);
      let label;
      if (isDaily) {
        label = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
      } else {
        // Synthetic clean ET trading clock label
        const startMin = 4 * 60 + 30; // 4:30 AM pre-market start
        const spanMin = 15 * 60; // through 7:30 PM after hours
        const m = Math.round(startMin + tNorm * spanMin);
        const hh = Math.floor(m / 60) % 24;
        const mm = m % 60;
        label = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
      }

      bars.push({
        time: ts,
        label,
        open,
        high,
        low,
        close: anchoredClose,
        volume,
        ext: isExt,
      });
    }

    // Exact last close
    bars[bars.length - 1].close = price;
    bars[bars.length - 1].high = Math.max(bars[bars.length - 1].high, price);
    bars[bars.length - 1].low = Math.min(bars[bars.length - 1].low, price);
    return bars;
  }

  /**
   * Draw filled Ripster EMA Cloud polygon switching colors cleanly at crossovers.
   */
  function drawCloud(ctx, xFor, yFor, fast, slow, fromIdx, toIdx, upColor, downColor) {
    let seg = [];
    let isUp = null;
    const flush = () => {
      if (seg.length < 2) return;
      ctx.beginPath();
      seg.forEach((p, k) => (k === 0 ? ctx.moveTo(p.x, p.f) : ctx.lineTo(p.x, p.f)));
      for (let k = seg.length - 1; k >= 0; k--) ctx.lineTo(seg[k].x, seg[k].s);
      ctx.closePath();
      ctx.fillStyle = isUp ? upColor : downColor;
      ctx.fill();
    };

    for (let i = fromIdx; i <= toIdx; i++) {
      if (fast[i] == null || slow[i] == null) {
        flush();
        seg = [];
        isUp = null;
        continue;
      }
      const x = xFor(i);
      const f = yFor(fast[i]);
      const s = yFor(slow[i]);
      const upNow = fast[i] >= slow[i];
      if (isUp !== null && upNow !== isUp) {
        // Interpolate crossing point for seamless flip
        const prev = seg[seg.length - 1];
        const dPrev = prev.fVal - prev.sVal;
        const dCur = fast[i] - slow[i];
        const denom = dPrev - dCur;
        const alpha = denom !== 0 ? Math.max(0, Math.min(1, dPrev / denom)) : 0.5;
        const crossX = prev.x + (x - prev.x) * alpha;
        const crossY = prev.f + (f - prev.f) * alpha;
        seg.push({ x: crossX, f: crossY, s: crossY, fVal: 0, sVal: 0 });
        flush();
        seg = [{ x: crossX, f: crossY, s: crossY, fVal: 0, sVal: 0 }, { x, f, s, fVal: fast[i], sVal: slow[i] }];
      } else {
        seg.push({ x, f, s, fVal: fast[i], sVal: slow[i] });
      }
      isUp = upNow;
    }
    flush();
  }

  /**
   * Render a realistic candlestick chart with EMA clouds, levels, volume & crosshair.
   */
  function renderCandles(canvas, opts = {}) {
    if (!canvas) return null;
    const {
      symbol = "AAPL",
      bars = [],
      levels = [], // [{ price, label, color, style: 'dashed'|'solid'|'dotted' }]
      show = { ema10: true, ema21: true, ema50: true, ema200: true, cloud512: true, cloud89: false, cloud3450: true, levels: true, ext: true, volume: true },
      compact = false,
      hoverIdx = null,
      sweeps = [], // from GVSweeps.find()
      watermark = null,
      priceFormatter = fmtPrice,
      view = null, // { count, offset }: bars shown and bars hidden on the right (zoom and pan)
    } = opts;

    const rect = canvas.getBoundingClientRect();
    const width = Math.max(120, Math.floor(rect.width || canvas.clientWidth || 640));
    const height = Math.max(90, Math.floor(rect.height || canvas.clientHeight || 280));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const P = getPalette();

    // Background fill
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = P.bg;
    ctx.fillRect(0, 0, width, height);

    if (!bars.length) return null;

    const pad = compact
      ? { top: 8, right: 48, bottom: 18, left: 4 }
      : { top: 14, right: 64, bottom: 24, left: 8 };
    const plotW = Math.max(40, width - pad.left - pad.right);
    const plotH = Math.max(40, height - pad.top - pad.bottom);

    const closes = bars.map((b) => b.close);
    const e5 = computeEMA(closes, 5);
    const e8 = computeEMA(closes, 8);
    const e9 = computeEMA(closes, 9);
    const e10 = computeEMA(closes, 10);
    const e12 = computeEMA(closes, 12);
    const e21 = computeEMA(closes, 21);
    const e34 = computeEMA(closes, 34);
    const e50 = computeEMA(closes, 50);
    const e200 = computeEMA(closes, Math.min(200, Math.max(20, bars.length - 5)));

    // Keep last visible bars proportional to width so candles look crisp and legible
    const defCount = compact ? Math.min(bars.length, 82) : Math.min(bars.length, Math.max(70, Math.floor(plotW / 5.4)));
    const visCount = view && view.count ? Math.max(12, Math.min(bars.length, Math.round(view.count))) : defCount;
    const offset = view && view.offset ? Math.max(0, Math.min(bars.length - visCount, Math.round(view.offset))) : 0;
    const endIdx = bars.length - 1 - offset;
    const startIdx = Math.max(0, endIdx - visCount + 1);
    const shownCount = endIdx - startIdx + 1;

    // Price range across visible bars + close-by levels
    let minP = Infinity;
    let maxP = -Infinity;
    let maxV = 1;
    for (let i = startIdx; i <= endIdx; i++) {
      const b = bars[i];
      if (b.low < minP) minP = b.low;
      if (b.high > maxP) maxP = b.high;
      if (b.volume > maxV) maxV = b.volume;
      if (show.cloud3450 && e50[i] != null) {
        if (e50[i] < minP) minP = e50[i];
        if (e50[i] > maxP) maxP = e50[i];
      }
    }
    const rawSpan = Math.max(0.01, maxP - minP);
    if (show.levels && levels.length) {
      levels.forEach((lv) => {
        const lastClose = bars[endIdx].close;
        const pinned = lv.pin && Math.abs(lv.price - lastClose) / lastClose < 0.015;
        if (lv.price != null && isFinite(lv.price) && (pinned || (lv.price > minP - rawSpan * 0.35 && lv.price < maxP + rawSpan * 0.35))) {
          if (lv.price < minP) minP = lv.price;
          if (lv.price > maxP) maxP = lv.price;
        }
      });
    }
    const span = Math.max(0.01, maxP - minP);
    minP -= span * (show.volume ? 0.22 : 0.08);
    // Leave room for an "LS" mark above the highest candle or below the lowest one
    const marked = sweeps.some((s) => s.i >= startIdx && s.i <= endIdx);
    maxP += span * (marked ? 0.16 : 0.08);

    const barStep = plotW / Math.max(1, shownCount + (compact ? 2 : 3));
    const xFor = (i) => pad.left + (i - startIdx + 0.5) * barStep;
    const yFor = (p) => pad.top + ((maxP - p) / Math.max(1e-6, maxP - minP)) * plotH;

    // Clip to plot area
    ctx.save();
    ctx.beginPath();
    ctx.rect(pad.left, pad.top, plotW, plotH);
    ctx.clip();

    // Extended hours (pre/post) shading
    if (show.ext) {
      ctx.fillStyle = P.extShade;
      let runStart = null;
      for (let i = startIdx; i <= endIdx + 1; i++) {
        const isExt = i <= endIdx && bars[i].ext;
        if (isExt && runStart === null) runStart = i;
        if (!isExt && runStart !== null) {
          const x0 = xFor(runStart) - barStep * 0.5;
          const x1 = xFor(i - 1) + barStep * 0.5;
          ctx.fillRect(x0, pad.top, x1 - x0, plotH);
          runStart = null;
        }
      }
    }

    // Subtle gridlines
    const hLines = compact ? 4 : 5;
    ctx.strokeStyle = P.grid;
    ctx.lineWidth = 1;
    for (let g = 0; g <= hLines; g++) {
      const y = Math.round(pad.top + (g / hLines) * plotH) + 0.5;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(pad.left + plotW, y);
      ctx.stroke();
    }
    const vStep = Math.max(10, Math.floor(shownCount / (compact ? 4 : 6)));
    for (let i = startIdx + vStep; i <= endIdx; i += vStep) {
      const x = Math.round(xFor(i)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, pad.top);
      ctx.lineTo(x, pad.top + plotH);
      ctx.stroke();
    }

    // Optional faint background ticker watermark (like reference MTF Clouds image!)
    if (watermark) {
      ctx.save();
      ctx.fillStyle = P.theme === "ivory" ? "rgba(28,25,20,0.045)" : "rgba(226,232,240,0.04)";
      ctx.font = `800 ${compact ? Math.min(34, Math.floor(plotH * 0.34)) : Math.min(64, Math.floor(plotH * 0.28))}px "Plus Jakarta Sans", Inter, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(watermark, pad.left + plotW / 2, pad.top + plotH * 0.48);
      ctx.restore();
    }

    // Volume histogram at bottom of plot
    if (show.volume) {
      const volH = plotH * (compact ? 0.16 : 0.18);
      const vw = Math.max(1, barStep * 0.68);
      for (let i = startIdx; i <= endIdx; i++) {
        const b = bars[i];
        const vh = Math.max(1, (b.volume / maxV) * volH);
        const x = xFor(i) - vw / 2;
        ctx.fillStyle = b.close >= b.open ? P.volUp : P.volDown;
        ctx.fillRect(x, pad.top + plotH - vh, vw, vh);
      }
    }

    // EMA Clouds (Ripster 34/50 first, then 8/9, then 5/12 on top)
    if (show.cloud3450) {
      drawCloud(ctx, xFor, yFor, e34, e50, startIdx, endIdx, P.c3450Up, P.c3450Dn);
    }
    if (show.cloud89) {
      drawCloud(ctx, xFor, yFor, e8, e9, startIdx, endIdx, P.c89Up, P.c89Dn);
    }
    if (show.cloud512) {
      drawCloud(ctx, xFor, yFor, e5, e12, startIdx, endIdx, P.c512Up, P.c512Dn);
    }

    // EMA lines
    const drawEMA = (arr, color, lw) => {
      ctx.beginPath();
      let started = false;
      for (let i = startIdx; i <= endIdx; i++) {
        if (arr[i] == null) continue;
        const x = xFor(i);
        const y = yFor(arr[i]);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      if (started) {
        ctx.strokeStyle = color;
        ctx.lineWidth = lw;
        ctx.stroke();
      }
    };
    if (show.ema200 && !compact) drawEMA(e200, P.ema200, 1.15);
    if (show.ema50) drawEMA(e50, P.ema50, compact ? 1.0 : 1.25);
    if (show.ema21) drawEMA(e21, P.ema21, compact ? 1.0 : 1.25);
    if (show.ema10 && !compact) drawEMA(e10, P.ema10, 1.1);

    // Session VWAP (resets each trading day; only bars with volume count, so pre/post-market is skipped)
    if (show.vwap && bars.length > 1 && bars[1].time - bars[0].time < 86400) {
      const vwColor = P.vwap || (P.theme === "ivory" ? "#c026d3" : "#e879f9");
      let day = null, pv = 0, vol = 0, started = false;
      ctx.save();
      ctx.strokeStyle = vwColor;
      ctx.lineWidth = compact ? 1.2 : 1.6;
      ctx.beginPath();
      for (let i = 0; i <= endIdx; i++) {
        const b = bars[i];
        const d = Math.floor((b.time || 0) / 86400);
        if (d !== day) {
          day = d; pv = 0; vol = 0; started = false;
        }
        if (b.volume > 0 && !b.ext) {
          pv += ((b.high + b.low + b.close) / 3) * b.volume;
          vol += b.volume;
        }
        if (b.ext || !(b.volume > 0)) { started = false; continue; } // VWAP is drawn for the regular session only
        if (i < startIdx || vol <= 0) continue;
        const x = xFor(i), y = yFor(pv / vol);
        if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Key S/R and GEX horizontal level lines (drawn beneath candles; pills drawn on top after candles)
    const levelLabels = [];
    const gexItems = [];
    const pendingPills = [];
    const placedPillYs = [];
    if (show.levels && levels.length) {
      levels.forEach((lv) => {
        if (lv.price == null || !isFinite(lv.price)) return;
        const y = yFor(lv.price);
        if (y < pad.top + 2 || y > pad.top + plotH - 2) return;
        if (lv.gex && window.GVGex) {
          // GEX zone (band + dotted edges + pill), drawn after the candles
          gexItems.push({ spec: lv.gex, y, h: Math.abs(yFor(lv.price + window.GVGex.halfBand(lv.gex)) - y) });
          if (lv.axis) levelLabels.push({ y, color: lv.gex.color, price: lv.price, axis: true, title: "" });
          return;
        }
        if (lv.zone) {
          // Soft band around a GEX wall: walls are zones, not exact prices.
          const zh = Math.max(4, Math.abs(yFor(lv.price * (1 + lv.zone)) - y));
          ctx.save();
          ctx.fillStyle = lv.color || P.callWall;
          ctx.globalAlpha = P.theme === "ivory" ? 0.07 : 0.11;
          ctx.fillRect(pad.left, y - zh, plotW, zh * 2);
          ctx.restore();
        }
        ctx.save();
        if (lv.style === "dashed") ctx.setLineDash([5, 4]);
        else if (lv.style === "dotted") ctx.setLineDash([2, 3]);
        ctx.strokeStyle = lv.color || P.callWall;
        ctx.globalAlpha = lv.alpha ?? 0.85;
        ctx.lineWidth = lv.width || (compact ? 1 : 1.2);
        ctx.beginPath();
        ctx.moveTo(pad.left, Math.round(y) + 0.5);
        ctx.lineTo(pad.left + plotW, Math.round(y) + 0.5);
        ctx.stroke();
        ctx.restore();

        if (lv.label) {
          let by = Math.max(pad.top + 2, Math.min(pad.top + plotH - 16, y - 16));
          const gap = compact ? 15 : 22;
          const collides = placedPillYs.some((py) => Math.abs(py - by) < gap);
          if (collides) {
            const altBelow = Math.min(pad.top + plotH - 16, y + 4);
            if (!placedPillYs.some((py) => Math.abs(py - altBelow) < gap)) {
              by = altBelow;
            } else {
              return;
            }
          }
          placedPillYs.push(by);
          pendingPills.push({ by, color: lv.color || P.callWall, text: compact && lv.tag ? lv.tag : `${lv.label} ${priceFormatter(lv.price)}` });
        }
        levelLabels.push({ y, color: lv.color || P.callWall, price: lv.price, axis: !!lv.axis, title: lv.title || "" });
      });
    }

    // OHLC Candlesticks (drawn on top of clouds!)
    const cw = Math.max(1.8, Math.min(compact ? 6.5 : 10, barStep * 0.68));
    for (let i = startIdx; i <= endIdx; i++) {
      const b = bars[i];
      const cx = Math.round(xFor(i)) + 0.5;
      const isUp = b.close >= b.open;
      const bodyColor = isUp ? P.up : P.down;
      const borderColor = isUp ? P.upBorder : P.downBorder;
      const yH = yFor(b.high);
      const yL = yFor(b.low);
      const yO = yFor(b.open);
      const yC = yFor(b.close);

      ctx.strokeStyle = borderColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, yH);
      ctx.lineTo(cx, yL);
      ctx.stroke();

      const top = Math.min(yO, yC);
      const bh = Math.max(1.3, Math.abs(yC - yO));
      ctx.fillStyle = bodyColor;
      ctx.fillRect(cx - cw / 2, top, cw, bh);
      if (cw >= 4) {
        ctx.strokeStyle = borderColor;
        ctx.lineWidth = 0.6;
        ctx.strokeRect(cx - cw / 2, top, cw, bh);
      }
    }

    if (gexItems.length) {
      window.GVGex.drawAll(ctx, gexItems, { x0: pad.left, x1: pad.left + plotW, fmt: priceFormatter, compact, theme: P.theme });
    }

    // Liquidity sweeps ("LS" marks), shared with the live charts
    if (sweeps.length && window.GVSweeps) {
      window.GVSweeps.draw(ctx, bars, sweeps, { x: xFor, y: yFor, from: startIdx, to: endIdx, compact, dark: P.theme !== "ivory" });
    }

    // Draw level pill badges ABOVE candles for razor-sharp legibility
    pendingPills.forEach((pill) => {
      ctx.save();
      ctx.font = '600 9.5px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      const tw = ctx.measureText(pill.text).width + 10;
      const bx = pad.left + 6;
      ctx.fillStyle = P.theme === "ivory" ? "rgba(255,253,248,0.96)" : "rgba(11,20,30,0.92)";
      ctx.strokeStyle = pill.color;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(bx, pill.by, tw, 14, 3) : ctx.rect(bx, pill.by, tw, 14);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = pill.color;
      ctx.fillText(pill.text, bx + 5, pill.by + 7.5);
      ctx.restore();
    });

    // Live last price dotted line
    const last = bars[endIdx];
    const lastY = yFor(last.close);
    const lastColor = last.close >= bars[startIdx].open ? P.up : P.down;
    ctx.save();
    ctx.setLineDash([2, 3]);
    ctx.strokeStyle = lastColor;
    ctx.globalAlpha = 0.72;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad.left, Math.round(lastY) + 0.5);
    ctx.lineTo(pad.left + plotW, Math.round(lastY) + 0.5);
    ctx.stroke();
    ctx.restore();

    // Hover crosshair inside plot
    if (hoverIdx != null && hoverIdx >= startIdx && hoverIdx <= endIdx) {
      const hx = Math.round(xFor(hoverIdx)) + 0.5;
      const hy = Math.round(yFor(bars[hoverIdx].close)) + 0.5;
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = P.crosshair;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, pad.top);
      ctx.lineTo(hx, pad.top + plotH);
      ctx.moveTo(pad.left, hy);
      ctx.lineTo(pad.left + plotW, hy);
      ctx.stroke();
      ctx.restore();
      ctx.beginPath();
      ctx.arc(hx, hy, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = bars[hoverIdx].close >= bars[hoverIdx].open ? P.up : P.down;
      ctx.fill();
      ctx.strokeStyle = P.bg;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    ctx.restore(); // end plot clip

    // Axis border lines
    ctx.strokeStyle = P.axisLine;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad.left + plotW + 0.5, pad.top);
    ctx.lineTo(pad.left + plotW + 0.5, pad.top + plotH);
    ctx.lineTo(pad.left, pad.top + plotH + 0.5);
    ctx.stroke();

    // Right price scale labels
    ctx.fillStyle = P.axis;
    ctx.font = `${compact ? 9 : 10}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    for (let g = 0; g <= hLines; g++) {
      const y = pad.top + (g / hLines) * plotH;
      const val = maxP - (g / hLines) * (maxP - minP);
      if (Math.abs(y - lastY) < 12) continue;
      ctx.fillText(priceFormatter(val), pad.left + plotW + 6, y);
    }

    // Level price tags on the right axis (call wall, flip, put wall), under the last-price pill
    const pillH = compact ? 14 : 16;
    const placedTags = [];
    levelLabels
      .filter((lb) => lb.axis)
      .sort((a, b) => (b.title === "Call Wall" || b.title === "Put Wall" || b.title === "GEX Flip" ? 1 : 0) - (a.title === "Call Wall" || a.title === "Put Wall" || a.title === "GEX Flip" ? 1 : 0))
      .forEach((lb) => {
      if (Math.abs(lb.y - lastY) < pillH) return;
      const ty = Math.max(pad.top + pillH / 2, Math.min(pad.top + plotH - pillH / 2, lb.y));
      if (placedTags.some((y) => Math.abs(y - ty) < pillH - 1)) return;
      placedTags.push(ty);
      if (lb.title) {
        // Name tag just left of the price axis, like TradingView price lines
        ctx.font = `600 ${compact ? 8.5 : 9.5}px "Inter", system-ui, sans-serif`;
        const tw = ctx.measureText(lb.title).width + 8;
        ctx.fillStyle = lb.color;
        ctx.beginPath();
        ctx.roundRect
          ? ctx.roundRect(pad.left + plotW - tw - 1, ty - pillH / 2, tw, pillH, 2)
          : ctx.rect(pad.left + plotW - tw - 1, ty - pillH / 2, tw, pillH);
        ctx.fill();
        ctx.fillStyle = P.theme === "ivory" ? "#ffffff" : "#04121c";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(lb.title, pad.left + plotW - tw / 2 - 1, ty + 0.5);
      }
      ctx.fillStyle = lb.color;
      ctx.beginPath();
      ctx.roundRect
        ? ctx.roundRect(pad.left + plotW + 1, ty - pillH / 2, pad.right - 3, pillH, 3)
        : ctx.rect(pad.left + plotW + 1, ty - pillH / 2, pad.right - 3, pillH);
      ctx.fill();
      ctx.fillStyle = P.theme === "ivory" ? "#ffffff" : "#04121c";
      ctx.font = `600 ${compact ? 9 : 10}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(priceFormatter(lb.price), pad.left + plotW + (pad.right - 2) / 2, ty + 0.5);
      });

    // Last price pill on right axis
    const py = Math.max(pad.top + pillH / 2, Math.min(pad.top + plotH - pillH / 2, lastY));
    ctx.fillStyle = lastColor;
    ctx.beginPath();
    ctx.roundRect
      ? ctx.roundRect(pad.left + plotW + 1, py - pillH / 2, pad.right - 3, pillH, 3)
      : ctx.rect(pad.left + plotW + 1, py - pillH / 2, pad.right - 3, pillH);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = `600 ${compact ? 9 : 10}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.textAlign = "center";
    ctx.fillText(priceFormatter(last.close), pad.left + plotW + (pad.right - 2) / 2, py + 0.5);

    // Bottom time axis labels
    ctx.fillStyle = P.axis;
    ctx.font = `${compact ? 8.5 : 9.5}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (let i = startIdx + Math.floor(vStep * 0.6); i <= endIdx - 2; i += vStep) {
      const x = xFor(i);
      if (x < pad.left + 16 || x > pad.left + plotW - 18) continue;
      ctx.fillText(bars[i].label || "", x, pad.top + plotH + (compact ? 4 : 6));
    }

    // Hover axis badge
    if (hoverIdx != null && hoverIdx >= startIdx && hoverIdx <= endIdx) {
      const hb = bars[hoverIdx];
      const hx = xFor(hoverIdx);
      const text = hb.label || "";
      const bw = Math.max(38, ctx.measureText(text).width + 10);
      const bx = Math.max(pad.left, Math.min(pad.left + plotW - bw, hx - bw / 2));
      ctx.fillStyle = P.crossLabelBg;
      ctx.fillRect(bx, pad.top + plotH + 1, bw, compact ? 15 : 18);
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, bx + bw / 2, pad.top + plotH + (compact ? 8.5 : 10));
    }

    return {
      startIdx,
      endIdx,
      defCount,
      visCount,
      offset,
      total: bars.length,
      barStep,
      padLeft: pad.left,
      plotW,
      bars,
      emas: { e10, e21, e50, e200 },
      idxFromClientX(clientX) {
        const r = canvas.getBoundingClientRect();
        const x = clientX - r.left;
        if (x < pad.left || x > pad.left + plotW) return null;
        const idx = Math.floor((x - pad.left) / barStep) + startIdx;
        return Math.max(startIdx, Math.min(endIdx, idx));
      },
    };
  }

  /**
   * Render realistic intraday market breadth area chart (matching Ivory Light screenshot!).
   */
  function renderBreadth(canvas, opts = {}) {
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(200, Math.floor(rect.width || canvas.clientWidth || 560));
    const height = Math.max(120, Math.floor(rect.height || canvas.clientHeight || 220));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const P = getPalette();
    ctx.fillStyle = P.bg;
    ctx.fillRect(0, 0, width, height);

    const pad = { top: 14, right: 34, bottom: 22, left: 32 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const n = 156;
    const rng = mulberry32(hashStr(opts.seed || "breadth-2026-12-24"));
    const s512 = [];
    const s3450 = [];
    const score = [];
    let a = 62, b = 65.5;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const driftA = t < 0.34 ? 0.14 : t < 0.56 ? -0.45 : t < 0.78 ? -0.05 : 0.08;
      const driftB = t < 0.38 ? 0.19 : t < 0.80 ? -0.21 : 0.18;
      a = Math.max(33, Math.min(78, a + driftA + (rng() - 0.5) * 2.6));
      b = Math.max(50, Math.min(79, b + driftB + (rng() - 0.5) * 1.4));
      s512.push(a);
      s3450.push(b);
      score.push((a * 0.45 + b * 0.55) - 48); // mapped -20..+30
    }
    // Smoothly ramp end values toward target readings (no vertical cliff at close)
    const endA = s512[n - 1], endB = s3450[n - 1];
    const targetA = 43.0, targetB = 59.7;
    const ramp = Math.min(28, n);
    for (let i = n - ramp; i < n; i++) {
      const u = (i - (n - ramp)) / Math.max(1, ramp - 1);
      const ease = u * u * (3 - 2 * u);
      s512[i] += (targetA - endA) * ease;
      s3450[i] += (targetB - endB) * ease;
      score[i] = s512[i] * 0.45 + s3450[i] * 0.55 - 48;
    }

    const xFor = (i) => pad.left + (i / (n - 1)) * plotW;
    const yPct = (v) => pad.top + ((90 - v) / 60) * plotH;

    // Subtle green/red horizontal bands around 50%
    ctx.fillStyle = P.theme === "ivory" ? "rgba(5,120,87,0.045)" : "rgba(52,211,153,0.06)";
    ctx.fillRect(pad.left, yPct(90), plotW, yPct(50) - yPct(90));
    ctx.fillStyle = P.theme === "ivory" ? "rgba(200,30,69,0.05)" : "rgba(251,113,133,0.06)";
    ctx.fillRect(pad.left, yPct(50), plotW, yPct(30) - yPct(50));

    // Gridlines & left percentage labels
    ctx.strokeStyle = P.grid;
    ctx.lineWidth = 1;
    ctx.fillStyle = P.axis;
    ctx.font = '9.5px "JetBrains Mono", ui-monospace, monospace';
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    [30, 40, 50, 60, 70, 80, 90].forEach((p) => {
      const y = Math.round(yPct(p)) + 0.5;
      ctx.beginPath();
      if (p === 50) ctx.setLineDash([4, 4]);
      else ctx.setLineDash([]);
      ctx.strokeStyle = p === 50 ? P.axisLine : P.grid;
      ctx.moveTo(pad.left, y);
      ctx.lineTo(pad.left + plotW, y);
      ctx.stroke();
      ctx.fillText(`${p}%`, pad.left - 5, y);
    });
    ctx.setLineDash([]);

    // Right score axis labels
    ctx.textAlign = "left";
    [-40, -20, 0, 20, 40, 60].forEach((sc) => {
      const p = 50 + sc * 0.65;
      const y = yPct(p);
      if (y < pad.top || y > pad.top + plotH) return;
      ctx.fillText(`${sc > 0 ? "+" : ""}${sc}`, pad.left + plotW + 5, y);
    });

    // Area between 50% and R 34/50 line (warm amber tint)
    ctx.beginPath();
    s3450.forEach((v, i) => (i === 0 ? ctx.moveTo(xFor(i), yPct(v)) : ctx.lineTo(xFor(i), yPct(v))));
    ctx.lineTo(xFor(n - 1), yPct(50));
    ctx.lineTo(xFor(0), yPct(50));
    ctx.closePath();
    ctx.fillStyle = P.theme === "ivory" ? "rgba(217,119,6,0.16)" : "rgba(251,191,36,0.13)";
    ctx.fill();

    // Area for R 5/12 Trend line (cool cyan tint)
    ctx.beginPath();
    s512.forEach((v, i) => (i === 0 ? ctx.moveTo(xFor(i), yPct(v)) : ctx.lineTo(xFor(i), yPct(v))));
    ctx.lineTo(xFor(n - 1), yPct(50));
    ctx.lineTo(xFor(0), yPct(50));
    ctx.closePath();
    ctx.fillStyle = P.theme === "ivory" ? "rgba(14,165,233,0.11)" : "rgba(56,189,248,0.11)";
    ctx.fill();

    // Score dashed violet/cyan line
    ctx.beginPath();
    ctx.setLineDash([3, 3]);
    score.forEach((sc, i) => {
      const y = yPct(50 + sc * 0.85);
      i === 0 ? ctx.moveTo(xFor(i), y) : ctx.lineTo(xFor(i), y);
    });
    ctx.strokeStyle = P.theme === "ivory" ? "#9333ea" : "#a5b4fc";
    ctx.globalAlpha = 0.72;
    ctx.lineWidth = 1.25;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    // R 34/50 amber line
    ctx.beginPath();
    s3450.forEach((v, i) => (i === 0 ? ctx.moveTo(xFor(i), yPct(v)) : ctx.lineTo(xFor(i), yPct(v))));
    ctx.strokeStyle = P.theme === "ivory" ? "#d97706" : "#fbbf24";
    ctx.lineWidth = 1.65;
    ctx.stroke();

    // R 5/12 cyan line
    ctx.beginPath();
    s512.forEach((v, i) => (i === 0 ? ctx.moveTo(xFor(i), yPct(v)) : ctx.lineTo(xFor(i), yPct(v))));
    ctx.strokeStyle = P.theme === "ivory" ? "#0284c7" : "#38bdf8";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Bottom axis labels
    const times = ["9:30", "10:00", "11:00", "12:00", "1:00", "2:00", "3:00", "4:00"];
    ctx.fillStyle = P.axis;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    times.forEach((t, k) => {
      const x = pad.left + (k / (times.length - 1)) * plotW;
      ctx.fillText(t, x, pad.top + plotH + 6);
    });
  }

  /**
   * Render a crisp semicircular Ripster breadth gauge SVG string.
   */
  function gaugeSVG({ value = 11, min = -50, max = 50, size = 160, showLabels = true } = {}) {
    const pct = Math.max(0, Math.min(1, (value - min) / (max - min)));
    const angle = -180 + pct * 180; // -180 (left) to 0 (right)
    const cx = 100, cy = 96, r = 74;
    const rad = (angle * Math.PI) / 180;
    const nx = cx + Math.cos(rad) * (r - 12);
    const ny = cy + Math.sin(rad) * (r - 12);
    const sign = value > 0 ? "+" : "";
    const color = value >= 15 ? "var(--emerald)" : value <= -15 ? "var(--rose)" : "var(--amber)";
    return `<svg viewBox="0 0 200 116" width="${size}" aria-label="Gauge value ${sign}${value}" class="gv-gauge-svg">
      <path d="M 26 96 A 74 74 0 0 1 68 29" fill="none" stroke="var(--rose)" stroke-width="14" stroke-linecap="butt" opacity="0.88"/>
      <path d="M 68 29 A 74 74 0 0 1 132 29" fill="none" stroke="var(--amber)" stroke-width="14" opacity="0.62"/>
      <path d="M 132 29 A 74 74 0 0 1 174 96" fill="none" stroke="var(--emerald)" stroke-width="14" opacity="0.88"/>
      <line x1="${cx}" y1="${cy}" x2="${nx.toFixed(1)}" y2="${ny.toFixed(1)}" stroke="${color}" stroke-width="4" stroke-linecap="round"/>
      <circle cx="${cx}" cy="${cy}" r="8" fill="var(--ink, var(--text-primary))" />
      <circle cx="${cx}" cy="${cy}" r="3.5" fill="var(--surface-solid)" />
      ${showLabels ? `<text x="20" y="112" fill="var(--rose)" font-size="10" font-weight="700" font-family="Inter,sans-serif">BEAR</text>
      <text x="152" y="112" fill="var(--emerald)" font-size="10" font-weight="700" font-family="Inter,sans-serif">BULL</text>` : ""}
    </svg>`;
  }

  window.GVChart = {
    generateBars,
    computeEMA,
    renderCandles,
    renderBreadth,
    gaugeSVG,
    fmtPrice,
    fmtVol,
    getPalette,
  };
})();
