/* Glassview Desk: plain-language lessons for GEX levels (#/learn/gex) and volume (#/learn/volume) and liquidity sweeps (#/learn/sweeps).
   desk.js draws the Learning board first; these lessons replace its body. */
(() => {
  "use strict";
  const view = document.getElementById("view");
  if (!view) return;

  // One made-up stock is used all the way through, so the numbers can be followed from card to card.
  const LEVELS = { call: [105, "Call wall", "--info"], flip: [100, "GEX flip", "--amber"], put: [95, "Put wall", "--rose"] };

  // prices: evenly spaced points; mark: index of the point to circle
  function sketch(keys, prices, mark, alt) {
    const all = prices.concat(keys.map((k) => LEVELS[k][0])), top = Math.max(...all);
    const y = (price) => 14 + (top - price) * 9.5, height = y(Math.min(...all)) + 14;
    const step = 196 / (prices.length - 1);
    const pts = prices.map((p, i) => [8 + i * step, y(p)]);
    const up = prices[prices.length - 1] >= prices[mark];
    return `<svg class="lv-svg" viewBox="0 0 300 ${height}" role="img" aria-label="${alt}">${keys.map((k) => {
      const [p, name, color] = LEVELS[k];
      return `<g style="color:var(${color})"><rect x="0" y="${y(p) - 4}" width="212" height="8" fill="currentColor" opacity=".14"/>
        <line x1="0" x2="212" y1="${y(p)}" y2="${y(p)}" stroke="currentColor" stroke-dasharray="2 4" stroke-width="1.5"/>
        <text x="219" y="${y(p) + 4}" fill="currentColor">${name} ${p}</text></g>`;
    }).join("")}
      <polyline points="${pts.map((p) => p.map((n) => n.toFixed(1)).join(",")).join(" ")}" fill="none" stroke="var(--text)" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>
      <circle cx="${pts[mark][0].toFixed(1)}" cy="${pts[mark][1].toFixed(1)}" r="6" fill="none" stroke="var(${up ? "--up" : "--dn"})" stroke-width="2.2"/></svg>`;
  }

  const plan = (side, entry, stop, target) => `<div class="lv-plan"><b class="${side === "Long" ? "up" : "dn"}">${side}</b>
    <span>Entry <b>${entry}</b></span><span>Stop <b class="dn">${stop}</b></span><span>Target <b class="up">${target}</b></span></div>`;
  const outcome = (title, svg, text, trade) => `<div class="card lv-case"><h3>${title}</h3>${svg}<p>${text}</p>${trade}</div>`;
  const level = (cls, name, line, why, cases) => `<section class="lv-level ${cls}"><h2>${name}</h2><p class="lv-line">${line}</p><p class="muted">${why}</p><div class="grid g2">${cases.join("")}</div></section>`;

  const gex = () => `
    <div class="card lv-top">
      ${sketch(["call", "flip", "put"], [99, 101, 100.4, 102.5, 101.6, 104.6, 103.4, 104.8, 102.9, 103], 7, "Price moving between a put wall at 95, a GEX flip at 100 and a call wall at 105")}
      <div><h2>Three levels to know</h2>
        <ul><li><b style="color:var(--info)">Call wall</b> often acts as a ceiling.</li>
          <li><b style="color:var(--amber)">GEX flip</b> splits calm trading from fast trading.</li>
          <li><b style="color:var(--rose)">Put wall</b> often acts as a floor.</li></ul>
        <p class="muted">They come from the hedging that options dealers do. Every example below uses the same made-up stock: put wall 95, flip 100, call wall 105.</p></div>
    </div>
    ${level("", "Call wall", "Rallies often slow down or stall here.", "Dealers tend to sell as price rises into it, which leans against the move.", [
      outcome("It holds", sketch(["call", "flip"], [100.5, 102, 101.6, 103.5, 104.9, 104.2, 104.7, 103, 102, 101.2], 6, "Price rises to the call wall at 105 and turns down"),
        "Price reaches 104.90, can't close above 105, and a 10-minute candle closes back at 104.", plan("Short", "104", "105.60", "100 (flip)")),
      outcome("It breaks", sketch(["call", "flip"], [101, 102.5, 104.6, 104, 106.3, 105.3, 106.6, 107.4, 108.6], 5, "Price closes above the call wall at 105, retests it and continues up"),
        "A candle closes at 106 on strong volume. Price dips back to 105.30 and holds, so the old ceiling is now a floor.", plan("Long", "105.40", "104.60", "Next wall up"))])}
    ${level("", "Put wall", "Drops often slow down or bounce here.", "Traders cash in puts and dealers buy back hedges, which can lift price. If it fails, hedging can add to the selling.", [
      outcome("It holds", sketch(["flip", "put"], [100, 98.4, 99, 97, 95.2, 96, 95.4, 97, 98.2, 99.6], 6, "Price falls to the put wall at 95 and bounces"),
        "Price drops to 95.20, stops falling, and a 10-minute candle closes back at 96.", plan("Long", "96", "94.40", "100 (flip)")),
      outcome("It breaks", sketch(["flip", "put"], [99, 97.5, 95.4, 96.2, 93.8, 94.7, 93.4, 92.4, 91], 5, "Price closes below the put wall at 95, retests it and continues down"),
        "A candle closes at 93.80 on strong volume. The bounce stops at 94.70, under the wall. Drops can speed up from here.", plan("Short", "94.60", "95.40", "Next wall down"))])}
    ${level("", "GEX flip", "Above it, moves tend to be calm. Below it, moves tend to be fast.", "It tells you how price may move, not which way. On some charts it is labelled HVL.", [
      outcome("Price is above the flip", sketch(["call", "flip", "put"], [102, 103.6, 101.2, 100.4, 101.8, 103, 101.6, 102.8, 104], 3, "Price swings gently above the flip at 100"),
        "Price dips from 103 to 100.40, holds the flip, and closes back at 101. Dips are more likely to be bought.", plan("Long", "101", "99.60", "105 (call wall)")),
      outcome("Price loses the flip", sketch(["call", "flip", "put"], [102.4, 101, 101.7, 99, 99.8, 97.6, 98.4, 96.4, 95.3], 4, "Price falls through the flip at 100 and drops quickly"),
        "A candle closes at 99, and the bounce fails at 99.80. Expect bigger candles and use a smaller size.", plan("Short", "99.40", "100.60", "95 (put wall)"))])}
    ${rules(["Wait for a 10-minute candle to close. A touch alone is not a signal.", "Treat each level as a zone, not an exact price.", "Levels move during the day as options trade, so press Refresh before you act.", "Check the volume before you trust a break."], ["#/learn/volume", "Next: volume"])}`;

  // Bars for the volume sketches: [height 0-1, up?]
  function bars(list, mark, alt) {
    const w = 300 / list.length;
    const avg = list.filter((_, i) => i !== mark).reduce((s, b) => s + b[0], 0) / (list.length - 1);
    return `<svg class="lv-svg" viewBox="0 0 300 110" role="img" aria-label="${alt}">${list.map(([h, up], i) =>
      `<rect x="${(i * w + 3).toFixed(1)}" y="${(102 - h * 92).toFixed(1)}" width="${(w - 6).toFixed(1)}" height="${(h * 92).toFixed(1)}" rx="2" fill="var(${up ? "--up" : "--dn"})" opacity="${i === mark ? 1 : 0.38}"/>`).join("")}
      <line x1="0" x2="300" y1="${(102 - avg * 92).toFixed(1)}" y2="${(102 - avg * 92).toFixed(1)}" stroke="var(--muted)" stroke-dasharray="4 4"/>
      <text x="2" y="${(97 - avg * 92).toFixed(1)}" fill="var(--muted)">Average</text></svg>`;
  }
  const rules = (list, [href, label]) => `<div class="card lv-rules"><h2>Before you trade it</h2><ol>${list.map((r) => `<li>${r}</li>`).join("")}</ol><a class="btn" href="${href}">${label}</a></div>`;

  const volume = () => `
    <div class="card lv-top">
      ${bars([[.35, 1], [.3, 0], [.38, 1], [.32, 0], [.36, 1], [.95, 1], [.6, 1], [.4, 0]], 5, "Volume bars with one bar far above the average line")}
      <div><h2>Volume shows how many shares traded</h2>
        <ul><li><b>High volume:</b> many traders are behind the move.</li><li><b>Low volume:</b> few are, so the move can fade.</li></ul>
        <p class="muted">RVOL compares today with normal. 1x is normal, 1.5x is strong and 0.7x is quiet.</p></div>
    </div>
    <section class="lv-level"><h2>Volume at a GEX level</h2><p class="lv-line">The level tells you where. Volume helps you judge if the move is real.</p>
      <div class="grid g2">
      ${outcome("Break on high volume", bars([[.35, 1], [.32, 1], [.3, 0], [.4, 1], [.92, 1], [.5, 0], [.62, 1], [.66, 1]], 4, "A tall green bar on the breakout"),
        "The call wall is 105. A candle closes at 106 with 80,000 shares against an average of 40,000. That is 2x, so the break is easier to trust.", '<p class="lv-verdict up">Wait for a retest of 105, then go long.</p>')}
      ${outcome("Break on low volume", bars([[.5, 1], [.46, 0], [.52, 1], [.44, 0], [.24, 1], [.55, 0], [.6, 0], [.5, 0]], 4, "A short green bar on the breakout, then red bars"),
        "Same wall, but the candle at 105.40 has only 25,000 shares against 40,000. That is about 0.6x. Price often slips back under 105.", '<p class="lv-verdict warn">Skip it. This is a common false break.</p>')}
      ${outcome("Bounce on high volume", bars([[.4, 0], [.46, 0], [.55, 0], [.9, 1], [.64, 1], [.48, 1], [.4, 0], [.5, 1]], 3, "Red bars, then a tall green bar at the put wall"),
        "Price falls to the put wall at 95. A green candle closes at 96 on 1.8x volume, so buyers stepped in.", '<p class="lv-verdict up">Long, with a stop just under 95.</p>')}
      ${outcome("Drop on high volume", bars([[.38, 0], [.34, 1], [.4, 0], [.44, 0], [.95, 0], [.7, 0], [.42, 1], [.6, 0]], 4, "A tall red bar on the breakdown"),
        "A red candle closes at 93.80, under the put wall, on 2x volume. Sellers are in control.", '<p class="lv-verdict dn">Don\'t buy the dip. Wait for 95 to be won back.</p>')}
      </div></section>
    ${rules(["Compare a candle with others at the same time of day. The open and close are always busy.", "Look for 1.5x volume or more on a break.", "Before 9:30 and after 4:00, volume is thin and moves are less reliable."], ["#/learn/sweeps", "Next: liquidity sweeps"])}`;

  // Candles: [open, close, low, high]. The marked candle is the one that sweeps the level.
  function candles(level, list, mark, low, alt) {
    const hi = Math.max(...list.map((c) => c[3])) + (low ? 0.3 : 2), lo = Math.min(...list.map((c) => c[2])) - (low ? 2 : 0.3);
    const y = (p) => 6 + ((hi - p) / (hi - lo)) * 138, w = 212 / list.length, x = (i) => (i + 0.5) * w;
    const c = `var(${low ? "--up" : "--dn"})`, d = low ? 1 : -1, tip = y(low ? list[mark][2] : list[mark][3]) + 4 * d;
    return `<svg class="lv-svg" viewBox="0 0 300 150" role="img" aria-label="${alt}">
      <line x1="0" x2="212" y1="${y(level)}" y2="${y(level)}" stroke="var(--amber)" stroke-width="1.5" stroke-dasharray="4 4"/>
      <text x="219" y="${y(level) + 4}" fill="var(--amber)">${low ? "Low" : "High"} ${level}</text>
      ${list.map(([o, cl, l, h], i) => `<g fill="var(${cl >= o ? "--up" : "--dn"})"><rect x="${x(i) - 0.7}" y="${y(h)}" width="1.4" height="${y(l) - y(h)}"/><rect x="${x(i) - w * 0.32}" y="${y(Math.max(o, cl))}" width="${w * 0.64}" height="${Math.max(1.5, Math.abs(y(o) - y(cl)))}"/></g>`).join("")}
      <g fill="${c}"><path d="M${x(mark)} ${tip}l6 ${7 * d}h-4v${6 * d}h-4v${-6 * d}h-4z"/><text x="${x(mark)}" y="${tip + (low ? 25 : -17)}" text-anchor="middle" font-weight="800">LS</text></g></svg>`;
  }

  const sweeps = () => `
    <div class="card lv-top">
      ${candles(95, [[98, 97, 96.6, 98.3], [97, 95.6, 95, 97.2], [95.6, 96.8, 95.4, 97], [96.8, 97.4, 96.4, 97.8], [97.4, 96, 95.8, 97.5], [96, 96.2, 93.9, 96.4], [96.2, 97.3, 96, 97.6], [97.3, 98.4, 97, 98.8]], 5, true, "Price dips under an earlier low at 95, closes back above it and rises")}
      <div><h2>A sweep is a quick grab past an old high or low</h2>
        <ul><li>Many stop orders sit just past earlier highs and lows.</li><li>Price pokes through, sets off those stops, then closes back inside.</li><li>Charts mark that candle <b>LS</b>, with an arrow for the way price may turn.</li></ul>
        <p class="muted">"Liquidity" means those waiting orders. Big traders need them to fill large trades.</p></div>
    </div>
    <section class="lv-level"><h2>Both sides</h2><p class="lv-line">Low swept: up arrow. High swept: down arrow.</p><div class="grid g2">
      ${outcome('Low swept <b class="up">↑ LS</b>', candles(95, [[97.5, 96.4, 96, 97.8], [96.4, 95.4, 95, 96.6], [95.4, 96.9, 95.2, 97.1], [96.9, 96, 95.8, 97.2], [96, 96.3, 94, 96.5], [96.3, 97.4, 96.1, 97.7], [97.4, 98.6, 97.2, 98.9]], 4, true, "A candle dips to 94, closes at 96.30 and price rises"),
        "The earlier low is 95. A candle drops to 94, then closes at 96.30. Sellers could not hold it under 95.", plan("Long", "96.30", "93.90", "Earlier high"))}
      ${outcome('High swept <b class="dn">↓ LS</b>', candles(105, [[102.5, 103.6, 102.2, 104], [103.6, 104.6, 103.4, 105], [104.6, 103.1, 102.9, 104.8], [103.1, 104, 102.8, 104.2], [104, 103.7, 103.5, 106], [103.7, 102.6, 102.3, 103.9], [102.6, 101.4, 101.1, 102.8]], 4, false, "A candle pokes up to 106, closes at 103.70 and price falls"),
        "The earlier high is 105. A candle pokes up to 106, then closes at 103.70. Buyers could not hold it above 105.", plan("Short", "103.70", "106.10", "Earlier low"))}
    </div></section>
    <section class="lv-level"><h2>Sweep or real break?</h2><p class="lv-line">Look at where the candle closes.</p><div class="grid g2">
      <div class="card lv-case"><h3>Sweep</h3><p>Only the wick goes past the level. The candle closes back inside, so it gets an LS mark.</p></div>
      <div class="card lv-case"><h3>Real break</h3><p>The candle closes past the level, often on high volume. It gets no LS mark, and price can keep going.</p></div>
    </div></section>
    ${rules(["Don't trade the arrow alone. In our check of 12 large stocks and funds, price went the arrow's way only about half the time.", "Look for a second reason, such as a put wall, a call wall or VWAP at the same price.", "Wait for the next candle to move the arrow's way before you enter.", "Put the stop just past the tip of the LS candle."], ["#/learn/quiz", "Try the quiz"])}`;

  const LESSONS = { gex: ["GEX levels", gex], volume: ["Volume", volume], sweeps: ["Liquidity sweeps", sweeps], quiz: ["Quiz", null] };

  function render() {
    const [page, id] = location.hash.replace(/^#\/?/, "").split("/");
    if (page !== "learn") return;
    const chips = view.querySelector(".page-head .chips"), body = view.querySelector(".grid.split");
    if (!chips || !body) return;
    const gexChip = chips.querySelector('[data-go="#/learn/gex"]');
    const chip = (to, label) => {
      const b = document.createElement("button");
      b.className = "chip"; b.dataset.go = `#/learn/${to}`; b.textContent = label;
      b.addEventListener("click", () => { location.hash = b.dataset.go; });
      return b;
    };
    if (gexChip) gexChip.after(chip("volume", "Volume"), chip("sweeps", "Liquidity sweeps"));
    chips.prepend(chip("quiz", "Quiz"));
    const lesson = LESSONS[id];
    if (!lesson) return;
    chips.querySelectorAll(".chip").forEach((c) => c.classList.toggle("on", c.dataset.go === `#/learn/${id}`));
    const box = document.createElement("div");
    box.className = "lv";
    if (lesson[1]) box.innerHTML = lesson[1]();
    body.replaceWith(box);
    if (id === "quiz") window.GVQuiz.mount(box);
    const note = box.nextElementSibling;
    if (note) note.textContent = id === "quiz" ? "For practice only. Past moves don't predict future ones. Not financial advice." : "Examples use made-up numbers. These levels show what often happens, not what will happen. Education only, not financial advice.";
    document.title = `${lesson[0]} · Learning board · Glassview Desk`;
  }
  window.addEventListener("hashchange", render);
  render();
})();
