/* Glassview GEX zones: one look for GEX Levels on every chart.
   Each level is a soft band with dotted edges and a pill label (CALL WALL 745.00).
   Primary levels (Call Wall, GEX Flip, Put Wall) are on by default; secondary strikes
   (C2..C9, P2..P9) are drawn smaller and only when the "Secondary GEX" toggle is on. */
(() => {
  "use strict";

  const FALLBACK = { callWall: "#1d4ed8", putWall: "#be123c", flip: "#b45309", theme: "ivory" };

  function palette() {
    try {
      if (window.GVTheme && typeof window.GVTheme.palette === "function") return Object.assign({}, FALLBACK, window.GVTheme.palette());
    } catch (e) { /* ignore */ }
    return FALLBACK;
  }

  function rgba(hex, a) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
    if (!m) return hex;
    const n = parseInt(m[1], 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }

  // levels: { C1, P1, HVL, C2.., P2.. } -> drawable specs
  function specs(levels, opts = {}) {
    const P = opts.palette || palette();
    const out = [];
    if (!levels) return out;
    const ok = (v) => v != null && isFinite(v) && v > 0;
    if (ok(levels.C1)) out.push({ price: +levels.C1, name: "CALL WALL", short: "CW", color: P.callWall, primary: true });
    if (ok(levels.HVL)) out.push({ price: +levels.HVL, name: "GEX FLIP", short: "FLIP", color: P.flip, primary: true });
    if (ok(levels.P1)) out.push({ price: +levels.P1, name: "PUT WALL", short: "PW", color: P.putWall, primary: true });
    if (opts.secondary) {
      Object.keys(levels)
        .filter((k) => /^[CP][2-9]$/.test(k) && ok(levels[k]))
        .sort((a, b) => (a[0] === b[0] ? +a[1] - +b[1] : a[0] === "C" ? -1 : 1))
        .forEach((k) => out.push({ price: +levels[k], name: k, short: k, color: k[0] === "C" ? P.callWall : P.putWall, primary: false }));
    }
    return out;
  }

  // Half-height of a zone, in price units.
  function halfBand(spec) {
    return spec.price * (spec.primary ? 0.0012 : 0.0006);
  }

  /**
   * Draw one zone in CSS pixels.
   * ctx: 2d context (already scaled), x0/x1: plot left/right, y: centre, h: half-height in px,
   * fmt: price formatter, compact: smaller label, labelX: right edge for the pill.
   */
  function drawZone(ctx, spec, { x0, x1, y, h, fmt, compact, theme, pillRight }) {
    const color = spec.color;
    const dark = theme && theme !== "ivory";
    const hh = Math.max(spec.primary ? 3 : 2, h);
    ctx.save();
    // band
    ctx.fillStyle = rgba(color, spec.primary ? (dark ? 0.13 : 0.09) : dark ? 0.07 : 0.05);
    ctx.fillRect(x0, y - hh, x1 - x0, hh * 2);
    // dotted edges
    ctx.fillStyle = rgba(color, spec.primary ? 0.85 : 0.55);
    const step = spec.primary ? 7 : 9;
    const r = spec.primary ? 1.35 : 1;
    for (let x = x0 + 3; x < x1; x += step) {
      ctx.beginPath(); ctx.arc(x, y - hh, r, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(x, y + hh, r, 0, Math.PI * 2); ctx.fill();
    }
    // pill label
    const text = compact && !spec.primary ? spec.short : `${compact ? spec.short : spec.name} ${fmt(spec.price)}`;
    const fs = compact ? 8.5 : spec.primary ? 10 : 9;
    ctx.font = `700 ${fs}px "JetBrains Mono", ui-monospace, monospace`;
    const tw = ctx.measureText(text).width;
    const ph = fs + 6;
    const pw = tw + 14;
    const px = Math.max(x0 + 4, (pillRight || x1) - pw - 8);
    const py = y - ph / 2;
    ctx.fillStyle = dark ? "rgba(6,16,26,0.86)" : "rgba(255,255,255,0.92)";
    ctx.strokeStyle = rgba(color, 0.9);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(px, py, pw, ph, ph / 2) : ctx.rect(px, py, pw, ph);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    // small dot marker inside the pill, like a level bullet
    ctx.beginPath(); ctx.arc(px + 6, y, 2, 0, Math.PI * 2); ctx.fill();
    ctx.fillText(text, px + 11, y + 0.5);
    ctx.restore();
    return { x: px, y: py, w: pw, h: ph };
  }

  // Draw a list of zones with simple label de-overlap (primary first).
  function drawAll(ctx, list, geo) {
    const placed = [];
    const ordered = list.slice().sort((a, b) => (b.spec.primary ? 1 : 0) - (a.spec.primary ? 1 : 0));
    ordered.forEach(({ spec, y, h }) => {
      let right = geo.pillRight || geo.x1;
      // shift the pill left if it would sit on another pill
      for (let k = 0; k < 4; k++) {
        const hit = placed.find((p) => Math.abs(p.cy - y) < 14 && right > p.x && right - 150 < p.x + p.w);
        if (!hit) break;
        right = hit.x - 6;
      }
      const box = drawZone(ctx, spec, Object.assign({}, geo, { y, h, pillRight: right }));
      placed.push({ x: box.x, w: box.w, cy: y });
    });
  }

  // Lightweight Charts series primitive that draws the zones behind candles.
  class Primitive {
    constructor(fmt) { this.list = []; this.visible = true; this.fmt = fmt || ((v) => v.toFixed(2)); }
    attached(p) { this.chart = p.chart; this.series = p.series; this.req = p.requestUpdate; }
    detached() { this.chart = null; }
    setLevels(list) { this.list = list || []; this.req && this.req(); }
    updateAllViews() {}
    paneViews() {
      const me = this;
      return [{ zOrder: () => "bottom", renderer: () => ({ draw(target) {
        if (!me.visible || !me.chart || !me.series || !me.list.length) return;
        target.useMediaCoordinateSpace(({ context: c, mediaSize: m }) => {
          const items = [];
          me.list.forEach((spec) => {
            const y = me.series.priceToCoordinate(spec.price);
            const yb = me.series.priceToCoordinate(spec.price + halfBand(spec));
            if (y == null || y < -20 || y > m.height + 20) return;
            items.push({ spec, y, h: yb == null ? 3 : Math.abs(y - yb) });
          });
          drawAll(c, items, { x0: 0, x1: m.width, fmt: me.fmt, compact: m.width < 520, theme: palette().theme });
        });
      } }) }];
    }
  }

  window.GVGex = { specs, halfBand, drawZone, drawAll, Primitive, palette };
})();
