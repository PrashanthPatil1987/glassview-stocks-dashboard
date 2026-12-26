/* Glassview: liquidity sweeps, marked "LS" on every chart.
   A sweep is one candle that trades past an earlier swing high or low (where many stops sit) and closes back on the other side.
     Low swept  -> up arrow under the candle.   High swept -> down arrow above the candle.
   Only finished regular-session candles count, so a mark never appears and then goes away. */
(() => {
  "use strict";
  const SWING = 5;      // a swing high or low is the most extreme of this many candles on each side
  const LOOKBACK = 120; // how many candles a swing level stays in play

  // bars: [{ time, open, high, low, close, ext }]. now: current time on the same clock as bar.time.
  // Returns [{ i, side: "low" | "high", price, from }], where from is the candle that made the level.
  function find(bars, now) {
    const out = [], n = bars.length;
    if (n < SWING * 2 + 2) return out;
    let step = Infinity;
    for (let i = Math.max(1, n - 60); i < n; i++) step = Math.min(step, bars[i].time - bars[i - 1].time);
    const length = step >= 86400 ? 6.5 * 3600 : step; // a daily candle starts at the open and ends at the close
    const end = now != null && now < bars[n - 1].time + length ? n - 1 : n;
    let highs = [], lows = []; // swing levels that price has not traded past yet
    for (let i = SWING; i < end; i++) {
      // The swing in the middle of the last 2 * SWING candles is only known now
      const p = i - SWING - 1, b = bars[i];
      if (p >= SWING) {
        let isHigh = true, isLow = true;
        for (let k = p - SWING; k < i; k++) {
          if (bars[k].high > bars[p].high || (k < p && bars[k].high === bars[p].high)) isHigh = false;
          if (bars[k].low < bars[p].low || (k < p && bars[k].low === bars[p].low)) isLow = false;
        }
        if (isHigh) highs.push(p);
        if (isLow) lows.push(p);
      }
      const hitH = highs.filter((k) => b.high > bars[k].high), hitL = lows.filter((k) => b.low < bars[k].low);
      highs = highs.filter((k) => b.high <= bars[k].high && i - k < LOOKBACK);
      lows = lows.filter((k) => b.low >= bars[k].low && i - k < LOOKBACK);
      if (b.ext) continue;
      const mid = (b.high + b.low) / 2;
      // The candle must close back past every level it took, and in the far half of its own range
      if (hitL.length) {
        const k = hitL.reduce((a, c) => (bars[c].low > bars[a].low ? c : a));
        if (b.close > bars[k].low && b.close > mid) out.push({ i, side: "low", price: bars[k].low, from: k });
      }
      if (hitH.length) {
        const k = hitH.reduce((a, c) => (bars[c].high < bars[a].high ? c : a));
        if (b.close < bars[k].high && b.close < mid) out.push({ i, side: "high", price: bars[k].high, from: k });
      }
    }
    return out;
  }

  // geo: { x(i), y(price), from, to, compact, dark }
  function draw(ctx, bars, list, geo) {
    const last = { low: -99, high: -99 }, s = geo.compact ? 4 : 5;
    ctx.save();
    ctx.textAlign = "center";
    ctx.font = `800 ${geo.compact ? 8.5 : 10}px "JetBrains Mono", ui-monospace, monospace`;
    list.forEach((w) => {
      if (w.i < geo.from || w.i > geo.to) return;
      const low = w.side === "low", x = geo.x(w.i), tip = geo.y(low ? bars[w.i].low : bars[w.i].high), level = geo.y(w.price);
      if (x == null || tip == null || level == null) return;
      const color = low ? (geo.dark ? "#34d399" : "#047857") : (geo.dark ? "#fb7185" : "#be123c"), d = low ? 1 : -1, y = tip + d * 4;
      // The level that was swept
      ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.globalAlpha = 0.7; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(geo.x(w.from), level); ctx.lineTo(x, level); ctx.stroke();
      ctx.setLineDash([]); ctx.globalAlpha = 1; ctx.fillStyle = color;
      // Arrow, pointing the way price often turns
      ctx.beginPath();
      ctx.moveTo(x, y); ctx.lineTo(x + s, y + d * s * 1.2); ctx.lineTo(x + s * 0.35, y + d * s * 1.2); ctx.lineTo(x + s * 0.35, y + d * s * 2.2);
      ctx.lineTo(x - s * 0.35, y + d * s * 2.2); ctx.lineTo(x - s * 0.35, y + d * s * 1.2); ctx.lineTo(x - s, y + d * s * 1.2);
      ctx.closePath(); ctx.fill();
      if (x - last[w.side] < 15) return; // no room for a second label when zoomed far out
      last[w.side] = x;
      const ty = y + d * (s * 2.2 + 3);
      ctx.textBaseline = low ? "top" : "bottom";
      ctx.strokeStyle = geo.dark ? "rgba(6,16,26,.85)" : "rgba(255,255,255,.9)"; ctx.lineWidth = 3; ctx.lineJoin = "round";
      ctx.strokeText("LS", x, ty); ctx.fillText("LS", x, ty);
    });
    ctx.restore();
  }

  // Lightweight Charts series primitive that draws the marks on top of the candles.
  class Primitive {
    constructor() { this.bars = []; this.list = []; this.visible = true; }
    attached(p) { this.chart = p.chart; this.series = p.series; this.req = p.requestUpdate; }
    detached() { this.chart = null; }
    setData(bars, now) { this.bars = bars; this.list = find(bars, now); this.req && this.req(); }
    show(on) { this.visible = on; this.req && this.req(); }
    updateAllViews() {}
    paneViews() {
      const me = this;
      return [{ zOrder: () => "top", renderer: () => ({ draw(target) {
        if (!me.visible || !me.chart || !me.list.length) return;
        const ts = me.chart.timeScale(), r = ts.getVisibleLogicalRange();
        if (!r) return;
        target.useMediaCoordinateSpace(({ context, mediaSize }) => draw(context, me.bars, me.list, {
          x: (i) => ts.logicalToCoordinate(i), y: (p) => me.series.priceToCoordinate(p), from: r.from - 1, to: r.to + 1,
          compact: mediaSize.width < 520, dark: document.documentElement.dataset.theme !== "ivory",
        }));
      } }) }];
    }
  }

  window.GVSweeps = { find, draw, Primitive };
})();
