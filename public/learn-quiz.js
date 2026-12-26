/* Glassview Desk: the chart quiz (#/learn/quiz). Shows a chart that stops at a setup and asks: up, down or sideways?
   Two kinds of question, picked at random and new every time:
   - Real stock: a daily chart from the last two years. The reveal is what really happened over the next 10 days.
   - Practice: a generated 10-minute chart with GEX levels, which have no price history to replay. */
(() => {
  "use strict";
  const STOCKS = ("AAPL MSFT NVDA AVGO AMD MU TSM INTC QCOM TXN AMAT LRCX KLAC ARM MRVL GOOGL AMZN META NFLX TSLA ORCL CRM ADBE NOW PLTR SNOW PANW CRWD SHOP UBER " +
    "ABNB COIN HOOD SOFI JPM BAC GS MS V MA AXP XOM CVX COP LLY UNH JNJ PFE MRK ABBV WMT COST TGT HD LOW NKE SBUX MCD DIS BA CAT DE GE HON LMT T VZ F GM SPY QQQ IWM").split(" ");
  const BEFORE = 45, AHEAD = 10, SIDE = "side";
  const NAME = { up: "Up", down: "Down", side: "Sideways" };
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  const store = {
    get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } },
  };

  /* ---- Real daily charts ---- */
  const ema = (v, n) => { const k = 2 / (n + 1); let e = v[0]; return v.map((x) => (e = x * k + e * (1 - k))); };
  const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;

  // Each setup: [what the setup points to, title, why]
  const REAL = {
    breakout: ["up", "Breakout on high volume", "Price closed above its 20-day high with at least 1.5x normal volume. Many buyers were behind the move."],
    weakBreak: [SIDE, "Breakout on low volume", "Price closed above its 20-day high, but volume was below normal. Without buyers behind it, a break often stalls."],
    breakdown: ["down", "Breakdown on high volume", "Price closed below its 20-day low with at least 1.5x normal volume. Sellers were in control."],
    pullback: ["up", "Pullback that held the 50 EMA", "The trend was up. Price dipped to the rising 50 EMA and closed back above it."],
    reject: ["down", "Bounce that failed at the 50 EMA", "The trend was down. Price bounced to the falling 50 EMA and closed back below it."],
    sweepLow: ["up", "Liquidity sweep of a low", "Price dipped under an earlier swing low, where many stops sit, then closed back above it. Sellers could not hold it down."],
    sweepHigh: ["down", "Liquidity sweep of a high", "Price poked above an earlier swing high, where many stops sit, then closed back below it. Buyers could not hold it up."],
    range: [SIDE, "Stuck in the middle of a range", "Price sat mid-range and the EMAs were flat and close together. Neither side was in control."],
  };

  function setups(b) {
    const c = b.map((x) => x.close), e21 = ema(c, 21), e50 = ema(c, 50), found = {};
    const tr = b.map((x, i) => (i ? Math.max(x.high, c[i - 1]) - Math.min(x.low, c[i - 1]) : x.high - x.low));
    const swept = new Map(window.GVSweeps.find(b).map((s) => [s.i, s]));
    for (let i = 60; i < b.length - AHEAD; i++) {
      const prior = b.slice(i - 20, i), x = b[i];
      const hi = Math.max(...prior.map((p) => p.high)), lo = Math.min(...prior.map((p) => p.low));
      const vol = x.volume / (mean(prior.map((p) => p.volume)) || 1), atr = mean(tr.slice(i - 13, i + 1));
      const spot = (x.close - lo) / (hi - lo), slope = (e50[i] - e50[i - 10]) / atr;
      let key = null;
      if (swept.has(i)) key = swept.get(i).side === "low" ? "sweepLow" : "sweepHigh";
      else if (x.close > hi) key = vol >= 1.5 ? "breakout" : vol < 0.9 ? "weakBreak" : null;
      else if (x.close < lo) key = vol >= 1.5 ? "breakdown" : null;
      else if (slope > 0.5 && e21[i] > e50[i] && x.low <= e50[i] + 0.2 * atr && x.close > e50[i] && x.close > x.open) key = "pullback";
      else if (slope < -0.5 && e21[i] < e50[i] && x.high >= e50[i] - 0.2 * atr && x.close < e50[i] && x.close < x.open) key = "reject";
      else if (Math.abs(slope) < 0.35 && Math.abs(e21[i] - e50[i]) < 0.5 * atr && spot > 0.35 && spot < 0.65) key = "range";
      if (key) (found[key] = found[key] || []).push({ i, atr, sweep: swept.get(i) });
    }
    return { found, e21, e50 };
  }

  async function realQuestion() {
    const sym = pick(STOCKS);
    const r = await fetch(`/api/intraday?symbol=${encodeURIComponent(sym)}&tf=1d&mode=full`, { credentials: "same-origin" });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const all = (await r.json()).bars.map(([time, open, high, low, close, volume]) => ({ time, open, high, low, close, volume })).filter((x) => x.open && x.close);
    const { found, e21, e50 } = setups(all), seen = store.get("gv.quizSeen", []);
    const left = Object.entries(found).map(([key, at]) => [key, at.filter((s) => !seen.includes(`${sym}:${all[s.i].time}`))]).filter(([, at]) => at.length);
    if (!left.length) throw new Error("No new setup for this stock");
    const [key, at] = pick(left), { i, atr, sweep } = pick(at);
    store.set("gv.quizSeen", [...seen, `${sym}:${all[i].time}`].slice(-500));
    const from = i - BEFORE + 1, to = i + AHEAD + 1, end = all[i + AHEAD].close, move = end - all[i].close;
    const [lean, title, why] = REAL[key];
    const day = new Date(all[i].time * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
    const chg = (move / all[i].close) * 100;
    return {
      tag: "Real stock · daily chart", ask: "Where is the price 10 trading days later?",
      bars: all.slice(from, to), shown: BEFORE, levels: [], sweep: sweep && { side: sweep.side, price: sweep.price, back: i - sweep.from },
      lines: [["EMA 21", "--amber", e21.slice(from, to)], ["EMA 50", "--info", e50.slice(from, to)]],
      // "Sideways" means the stock moved less than 1.5 of its average daily ranges.
      answer: move > 1.5 * atr ? "up" : move < -1.5 * atr ? "down" : SIDE,
      lean, title, why,
      source: `This was <a class="tk" href="#/charts/${sym}">${sym}</a> on ${day}. Ten trading days later it was ${chg >= 0 ? "+" : ""}${chg.toFixed(1)}%.`,
    };
  }

  /* ---- Practice charts with GEX levels ---- */
  // w: waypoints [bar, price]; the question stops at bar 44. v: volume of single bars, as a multiple of normal.
  const p2 = (n) => (n % 1 ? n.toFixed(2) : String(n));
  const GEX = {
    up: [
      (L, u) => ({ title: "Put wall held", w: [[0, L.flip + u], [16, L.flip - u], [32, L.put + 0.25 * u], [38, L.put + 0.45 * u], [44, L.put + 1.1 * u], [54, L.flip - 0.3 * u]], v: { 43: 1.8, 44: 2 },
        why: `Price fell to the put wall at ${p2(L.put)}, stopped, and turned up on strong volume. The put wall often acts as a floor.` }),
      (L, u) => ({ title: "Call wall broke and held", w: [[0, L.flip + 0.5 * u], [26, L.call - 0.6 * u], [32, L.call + 1.3 * u], [40, L.call + 0.35 * u], [44, L.call + 0.8 * u], [54, L.call + 3.4 * u]], v: { 30: 2.2, 31: 2.5, 32: 2.1 },
        why: `Price broke the call wall at ${p2(L.call)} on high volume, dipped back and held it. The old ceiling became a floor.` }),
      (L, u) => ({ title: "GEX flip held", w: [[0, L.flip + 1.2 * u], [18, L.flip + 2.6 * u], [36, L.flip + 0.3 * u], [40, L.flip + 0.4 * u], [44, L.flip + 1 * u], [54, L.call - 0.4 * u]], v: { 43: 1.6, 44: 1.8 },
        why: `Price dipped to the GEX flip at ${p2(L.flip)} and closed back up. Above the flip, dips are more likely to be bought.` }),
    ],
    down: [
      (L, u) => ({ title: "Call wall held", w: [[0, L.flip - 0.5 * u], [28, L.call - 0.3 * u], [34, L.call - 0.7 * u], [39, L.call - 0.25 * u], [44, L.call - 1.1 * u], [54, L.flip + 0.4 * u]], v: { 43: 1.6, 44: 1.9 },
        why: `Price tried the call wall at ${p2(L.call)} twice and couldn't close above it. The call wall often acts as a ceiling.` }),
      (L, u) => ({ title: "Put wall broke", w: [[0, L.flip - 0.3 * u], [26, L.put + 0.6 * u], [32, L.put - 1.3 * u], [40, L.put - 0.35 * u], [44, L.put - 0.8 * u], [54, L.put - 3.4 * u]], v: { 30: 2.2, 31: 2.6, 32: 2.2 },
        why: `Price broke the put wall at ${p2(L.put)} on high volume, and the bounce failed under it. Below the put wall, drops can speed up.` }),
      (L, u) => ({ title: "GEX flip was lost", w: [[0, L.flip + 2.4 * u], [26, L.flip + 0.6 * u], [32, L.flip - 1.2 * u], [40, L.flip - 0.35 * u], [44, L.flip - 0.9 * u], [54, L.put + 0.4 * u]], v: { 31: 1.9, 32: 2.2, 44: 1.6 },
        why: `Price fell under the GEX flip at ${p2(L.flip)} and couldn't win it back. Below the flip, moves tend to be faster.` }),
      (L, u) => ({ title: "False break of the call wall", w: [[0, L.flip + 0.3 * u], [36, L.call - 0.4 * u], [42, L.call + 0.6 * u], [44, L.call + 0.45 * u], [54, L.call - 2.3 * u]], v: { 40: 0.5, 41: 0.5, 42: 0.45, 43: 0.4, 44: 0.4 },
        why: `Price slipped above the call wall at ${p2(L.call)}, but volume was only about half of normal. A break without volume often falls back.` }),
    ],
    side: [
      (L, u) => { const m = (L.flip + L.call) / 2; return { title: "Quiet between two levels", w: [[0, L.flip + 0.5 * u], [10, m + 1.1 * u], [18, m - 0.9 * u], [26, m + 0.7 * u], [34, m - 0.4 * u], [44, m], [49, m + 0.45 * u], [54, m - 0.1 * u]], quiet: true,
        why: `Price sat between the GEX flip at ${p2(L.flip)} and the call wall at ${p2(L.call)}. Swings and volume were shrinking, and above the flip moves tend to be calm.` }; },
      (L, u) => ({ title: "Pinned at the call wall", w: [[0, L.flip + 0.8 * u], [18, L.call - 0.5 * u], [24, L.call + 0.3 * u], [31, L.call - 0.3 * u], [38, L.call + 0.2 * u], [44, L.call - 0.1 * u], [49, L.call + 0.25 * u], [54, L.call - 0.15 * u]], quiet: true,
        why: `Price kept crossing the call wall at ${p2(L.call)} in small candles on low volume. Dealer hedging can hold price close to a big level.` }),
    ],
  };

  function gexQuestion() {
    const base = rnd(40, 600), u = base * rnd(0.003, 0.006);
    const step = [10, 5, 2.5, 1, 0.5].find((s) => s <= 2 * u) || 0.5;
    const round = (v) => Math.round(v / step) * step;
    const flip = round(base), L = { flip, call: flip + Math.max(step, round(rnd(4, 5.5) * u)), put: flip - Math.max(step, round(rnd(4, 5.5) * u)) };
    const answer = pick(["up", "down", SIDE]), s = pick(GEX[answer])(L, u);
    const at = (i) => { const k = Math.max(1, s.w.findIndex(([b]) => b >= i)), [a, pa] = s.w[k - 1], [b, pb] = s.w[k]; return pa + ((pb - pa) * (i - a)) / (b - a); };
    let prev = at(0) - rnd(-0.2, 0.2) * u;
    const bars = Array.from({ length: BEFORE + AHEAD }, (_, i) => {
      const calm = s.quiet && i > 24 ? 0.55 : 1, open = prev;
      // Keep the setup candles close to the plan, so the chart always shows what the answer describes
      const close = at(i) + rnd(-1, 1) * u * (i > 28 && i < 45 ? 0.12 : 0.3) * calm;
      prev = close;
      const wick = () => rnd(0.04, 0.26) * u * calm;
      return { open, close, high: Math.max(open, close) + wick(), low: Math.min(open, close) - wick(), volume: ((s.v && s.v[i]) || rnd(0.7, 1.2) * (s.quiet && i > 24 ? 0.6 : 1)) * 1000 };
    });
    return {
      tag: "Practice chart · 10-minute · made-up stock", ask: "Where does the price go next?",
      bars, shown: BEFORE, lines: [], answer, lean: answer, title: s.title, why: s.why, source: "",
      levels: [["Call wall", "--info", L.call], ["GEX flip", "--amber", L.flip], ["Put wall", "--rose", L.put]],
    };
  }

  async function question() {
    if (Math.random() < 0.5) {
      for (let n = 0; n < 2; n++) { try { return await realQuestion(); } catch { /* try another stock, then a practice chart */ } }
    }
    return gexQuestion();
  }

  /* ---- Drawing ---- */
  function draw(host, q, open) {
    const W = Math.max(280, host.clientWidth), narrow = W < 560, H = narrow ? 320 : 400, right = 58, volH = 56, plotH = H - volH - 14;
    const skip = narrow ? 15 : 0, bars = q.bars.slice(skip), shown = q.shown - skip, seen = open ? bars : bars.slice(0, shown);
    // The price range is fixed before the reveal and only uses what is on screen, so it gives nothing away.
    const near = q.levels.map((l) => l[2]);
    let hi = Math.max(...seen.map((b) => b.high)), lo = Math.min(...seen.map((b) => b.low));
    const span = hi - lo;
    near.forEach((p) => { if (p < hi + span * 0.6 && p > lo - span * 0.6) { hi = Math.max(hi, p); lo = Math.min(lo, p); } });
    const pad = (hi - lo) * 0.1; hi += pad; lo -= pad;
    const step = (W - right) / bars.length, x = (i) => (i + 0.5) * step, y = (p) => 6 + ((hi - p) / (hi - lo)) * (plotH - 6);
    const vMax = Math.max(...seen.map((b) => b.volume)) || 1, w = Math.max(2, step * 0.66), f = (n) => n.toFixed(1);
    const candles = seen.map((b, i) => {
      const c = b.close >= b.open ? "--up" : "--dn", top = y(Math.max(b.open, b.close)), h = Math.max(1, Math.abs(y(b.open) - y(b.close))), vh = (b.volume / vMax) * volH;
      return `<g fill="var(${c})" stroke="none"${i >= shown ? ` class="qz-new" style="animation-delay:${(i - shown) * 70}ms"` : ""}><rect x="${f(x(i) - 0.6)}" y="${f(y(b.high))}" width="1.2" height="${f(y(b.low) - y(b.high))}"/>
        <rect x="${f(x(i) - w / 2)}" y="${f(top)}" width="${f(w)}" height="${f(h)}"/><rect x="${f(x(i) - w / 2)}" y="${f(H - vh)}" width="${f(w)}" height="${f(vh)}" opacity=".4"/></g>`;
    }).join("");
    const cut = shown * step;
    const sweepMark = () => {
      const low = q.sweep.side === "low", b = bars[shown - 1], d = low ? 1 : -1, tip = y(low ? b.low : b.high) + 4 * d, mx = x(shown - 1), ly = y(q.sweep.price);
      return `<g fill="currentColor" style="color:var(${low ? "--up" : "--dn"})"><line x1="${f(Math.max(0, mx - q.sweep.back * step))}" x2="${f(mx)}" y1="${f(ly)}" y2="${f(ly)}" stroke="currentColor" stroke-dasharray="3 3"/><path d="M${f(mx)} ${f(tip)}l6 ${7 * d}h-4v${6 * d}h-4v${-6 * d}h-4z"/><text x="${f(mx)}" y="${f(tip + (low ? 25 : -17))}" text-anchor="middle" class="qz-lvl">LS</text></g>`;
    };
    host.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Candlestick chart that stops at the setup">
      ${[0, 1, 2, 3, 4].map((n) => { const p = lo + ((hi - lo) * (n + 0.5)) / 5; return `<line x1="0" x2="${W - right}" y1="${f(y(p))}" y2="${f(y(p))}" stroke="var(--line)"/><text x="${W - right + 6}" y="${f(y(p) + 4)}" fill="var(--dim)">${p.toFixed(p < 100 ? 2 : 1)}</text>`; }).join("")}
      <rect x="${f(cut)}" y="0" width="${f(W - right - cut)}" height="${H}" fill="var(--accent-soft)"/>
      ${open ? "" : `<text x="${f((cut + W - right) / 2)}" y="${plotH / 2 + 12}" class="qz-mark" text-anchor="middle" fill="var(--accent)">?</text>`}
      ${q.levels.filter((l) => l[2] < hi && l[2] > lo).map(([name, c, p]) => `<g style="color:var(${c})"><rect x="0" width="${W - right}" y="${f(y(p) - 4)}" height="8" fill="currentColor" opacity=".13"/><line x1="0" x2="${W - right}" y1="${f(y(p))}" y2="${f(y(p))}" stroke="currentColor" stroke-width="1.5" stroke-dasharray="2 4"/></g>`).join("")}
      ${candles}
      ${q.levels.filter((l) => l[2] < hi && l[2] > lo).map(([name, c, p]) => `<text x="4" y="${f(y(p) - 8)}" fill="var(${c})" class="qz-lvl">${name} ${p2(p)}</text>`).join("")}
      ${q.lines.map(([, c, v]) => `<polyline fill="none" stroke="var(${c})" stroke-width="1.8" points="${v.slice(skip, skip + seen.length).map((p, i) => `${f(x(i))},${f(Math.min(plotH, Math.max(0, y(p))))}`).join(" ")}"/>`).join("")}
      ${open && q.sweep ? sweepMark() : ""}
    </svg>${q.lines.length ? `<div class="qz-key">${q.lines.map(([n, c]) => `<span><i style="background:var(${c})"></i>${n}</span>`).join("")}</div>` : ""}`;
  }

  /* ---- The quiz card ---- */
  let run = 0;
  function mount(box) {
    const my = ++run;
    box.innerHTML = `<div class="card qz"><div class="qz-top"><span class="qz-tag"></span><span class="qz-score"></span></div>
      <div class="qz-chart"><div class="skel" style="height:380px"></div></div>
      <h2 class="qz-ask"></h2><div class="qz-picks"></div><div class="qz-result" role="status" aria-live="polite"></div></div>`;
    const $ = (s) => box.querySelector(s), chart = $(".qz-chart");
    let q = null, open = false, width = 0;
    const score = () => { const s = store.get("gv.quiz", { right: 0, total: 0 }); $(".qz-score").textContent = s.total ? `Score ${s.right} of ${s.total}` : ""; return s; };

    async function next() {
      q = null; open = false;
      $(".qz-result").innerHTML = ""; $(".qz-picks").innerHTML = "";
      const got = await question();
      if (my !== run || !box.isConnected) return;
      q = got;
      $(".qz-tag").textContent = q.tag; $(".qz-ask").textContent = q.ask;
      $(".qz-picks").innerHTML = ["up", SIDE, "down"].map((a) => `<button type="button" class="qz-pick" data-a="${a}">${{ up: "↑", side: "→", down: "↓" }[a]} ${NAME[a]}</button>`).join("");
      draw(chart, q, false);
    }

    $(".qz-picks").addEventListener("click", (e) => {
      const b = e.target.closest(".qz-pick");
      if (!b || !q || open) return;
      open = true;
      const mine = b.dataset.a, right = mine === q.answer, failed = q.lean !== q.answer, goodRead = !right && mine === q.lean;
      box.querySelectorAll(".qz-pick").forEach((x) => { x.disabled = true; x.classList.toggle("right", x.dataset.a === q.answer); x.classList.toggle("wrong", x === b && !right && !goodRead); });
      // A sound read of a setup that then failed is not counted as a wrong answer.
      if (!goodRead) { const s = score(); store.set("gv.quiz", { right: s.right + (right ? 1 : 0), total: s.total + 1 }); score(); }
      const head = right ? "Correct" : goodRead ? "Good read, but this one failed" : `Not this time. It went ${NAME[q.answer].toLowerCase()}`;
      $(".qz-result").innerHTML = `<h3 class="${right ? "up" : goodRead ? "warn" : "dn"}">${head}</h3>
        <p><b>${q.title}.</b> ${q.why}</p>
        ${failed ? `<p>The setup pointed ${NAME[q.lean].toLowerCase()}, but the price went ${NAME[q.answer].toLowerCase()}. No setup works every time, so always use a stop.</p>` : ""}
        ${q.source ? `<p>${q.source}</p>` : ""}<button type="button" class="btn primary" id="qzNext">Next chart</button>`;
      draw(chart, q, true);
      $("#qzNext").addEventListener("click", next);
      $("#qzNext").focus({ preventScroll: true });
    });
    new ResizeObserver(() => { if (q && chart.clientWidth !== width) { width = chart.clientWidth; draw(chart, q, open); } }).observe(chart);
    score(); next();
  }

  window.GVQuiz = { mount };
})();
