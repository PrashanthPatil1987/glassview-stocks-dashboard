/* Glassview Desk navigation: the tile home page (#/home), trade-type labels, ticker tabs and click-to-chart.
   Loads before desk.js so it can choose the start page and own the #/home route. */
(() => {
  "use strict";
  const HOME = "home";
  const parts = () => location.hash.replace(/^#\/?/, "").split("/");
  if (!parts()[0]) history.replaceState(null, "", "#/" + HOME);

  const ICONS = {
    bolt: '<path d="M13 3 5 14h6l-1 7 8-11h-6z"/>',
    target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
    scan: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M8 9h8M8 12h8M8 15h5"/>',
    up: '<path d="M12 20V5M6 11l6-6 6 6"/>',
    down: '<path d="M12 4v15M6 13l6 6 6-6"/>',
    swing: '<path d="M3 17l5-6 4 4 8-9M15 6h5v5"/>',
    trophy: '<path d="M8 4h8v6a4 4 0 0 1-8 0zM8 6H4v1a4 4 0 0 0 4 4M16 6h4v1a4 4 0 0 1-4 4M12 14v4M8 20h8"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    gauge: '<path d="M4 18a9 9 0 1 1 16 0M12 14l4-5"/><circle cx="12" cy="14" r="1"/>',
    grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
    candles: '<path d="M7 3v4M7 15v5M17 4v5M17 17v3"/><rect x="4.5" y="7" width="5" height="8" rx="1"/><rect x="14.5" y="9" width="5" height="8" rx="1"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1"/>',
    rocket: '<path d="M4 18 10 9l4 4 6-9M4 21h16"/>',
    bars: '<path d="M5 20v-6M10 20V9M15 20v-8M20 20V4"/>',
    news: '<path d="M5 4h12v14a2 2 0 0 0 2 2H7a2 2 0 0 1-2-2zM17 9h3v9a2 2 0 0 1-2 2M8 8h6M8 12h6M8 16h4"/>',
    star: '<path d="m12 4 2.4 5 5.6.7-4.1 3.8 1.1 5.5-5-2.8L7 19l1.1-5.5L4 9.7 9.6 9z"/>',
    person: '<circle cx="12" cy="8" r="4"/><path d="M4 20a8 8 0 0 1 16 0"/>',
    quiz: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.7M12 16.5v.1"/>',
    book: '<path d="M12 6c-2-1.5-5-2-8-2v14c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2zM12 6v14"/>',
  };
  const icon = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;

  // Every destination lives here once: [href, label, icon, note]
  const SECTIONS = [
    { name: "Research", tiles: [
      ["#/charts", "Charts", "candles"], ["#/overview", "Overview", "eye"], ["#/sectors", "Sectors", "grid"], ["#/news", "News", "news"],
      ["#/catalysts", "Catalysts", "star"], ["#/insiders", "Insiders", "person"], ["#/learn", "Learn", "book"], ["#/learn/quiz", "Quiz", "quiz"]] },
    { name: "Plan", tiles: [
      ["#/analyze", "Analyze", "target"], ["#/snapshot", "GEX scan", "scan"], ["#/buyzone", "Buy zone", "up"], ["#/sellzone", "Sell zone", "down"],
      ["/dashboard#momentum", "Momentum", "rocket"], ["#/stockbee", "Stockbee", "bars"], ["#/breadth", "Breadth", "gauge"], ["/dashboard", "Top 20", "list"]] },
    { name: "Execute", cls: "execute", tiles: [
      ["#/daytrade", "Day trade", "bolt", "In and out today"], ["#/longpicks", "Swing trade", "swing", "Days to weeks"],
      ["#/leaders", "Long term", "trophy", "Weeks to months"]] },
  ];
  // Trade type shown next to the page title, so it is always clear how long a plan is meant to be held.
  const DAY = { name: "Day trade", hold: "In and out today", kind: "day" };
  const TYPE = {
    daytrade: DAY, analyze: DAY, snapshot: DAY, buyzone: DAY, sellzone: DAY,
    longpicks: { name: "Swing trade", hold: "Days to weeks", kind: "swing" },
    leaders: { name: "Long term", hold: "Weeks to months", kind: "long" },
  };
  const TABS = [["charts", "Chart"], ["daytrade", "Day plan"], ["analyze", "Analyze"], ["news", "News"], ["catalysts", "Catalysts"], ["insiders", "Insiders"]];

  const main = document.querySelector(".main"), view = document.getElementById("view"), tape = document.getElementById("tape");
  const home = document.createElement("main");
  home.id = "homeView"; home.className = "view"; home.tabIndex = -1;
  home.innerHTML = `<h1 class="sr-only">Glassview menu</h1><div class="home-grid">${SECTIONS.map((s) =>
    `<section class="home-sec ${s.cls || ""}"><h2>${s.name}</h2>
      <div class="home-tiles">${s.tiles.map(([href, label, ic, note]) => `<a class="home-tile" href="${href}">${icon(ic)}<span>${label}${note ? `<small>${note}</small>` : ""}</span></a>`).join("")}</div></section>`).join("")}</div>`;
  main.insertBefore(home, view);
  const tabs = document.createElement("nav");
  tabs.id = "tickerTabs"; tabs.hidden = true; tabs.setAttribute("aria-label", "Pages for this ticker");
  main.insertBefore(tabs, home);

  const LS = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } } };
  const arg = (v) => { try { return decodeURIComponent(v || "").toUpperCase(); } catch { return ""; } };

  function route() {
    const [page, raw] = parts(), sym = arg(raw), onHome = page === HOME;
    document.body.classList.toggle("on-home", onHome);
    document.body.classList.toggle("plan-first", page === "daytrade" || page === "analyze");
    document.getElementById("homeBtn").setAttribute("aria-current", onHome ? "page" : "false");
    if (onHome) { document.title = "Glassview Desk"; window.scrollTo(0, 0); }
    const one = /^[A-Z0-9.^-]{1,10}$/.test(sym) && TABS.some(([id]) => id === page);
    tabs.hidden = !one;
    if (one) {
      tabs.innerHTML = `<b>${sym}</b>` + TABS.map(([id, label]) =>
        `<a href="#/${id}/${encodeURIComponent(sym)}"${id === page ? ' class="active" aria-current="page"' : ""}>${label}</a>`).join("");
    }
    return onHome;
  }

  // The Charts tile reopens the user's own set of charts, not the last single ticker they clicked.
  function keepChartSet() {
    const [page, raw] = parts();
    if (page !== "charts" || !raw) return;
    const list = arg(raw);
    if (/[\s,]/.test(list)) LS.set("gv.chartSet", list);
    else LS.set("cw.charts", JSON.stringify(LS.get("gv.chartSet") || "SPY,QQQ,VIX"));
  }

  window.addEventListener("hashchange", (e) => {
    // Home needs no data, so the page scripts are not told about it.
    if (route()) { e.stopImmediatePropagation(); return; }
    setTimeout(keepChartSet, 0);
  });

  /* ---- Page heads: trade-type label, and the long intro behind an info button ---- */
  function heads() {
    const page = parts()[0], type = TYPE[page];
    document.querySelectorAll("#view .page-head, #lbView .page-head").forEach((head) => {
      if (head.dataset.nav) return;
      head.dataset.nav = "1";
      const h1 = head.querySelector("h1"), p = head.querySelector("p");
      if (!h1) return;
      if (page === "longpicks") h1.textContent = "Swing picks";
      if (p) {
        p.hidden = true;
        const b = document.createElement("button");
        b.type = "button"; b.className = "info-btn"; b.textContent = "i";
        b.setAttribute("aria-label", "About this page"); b.setAttribute("aria-expanded", "false");
        b.addEventListener("click", () => { p.hidden = !p.hidden; b.setAttribute("aria-expanded", String(!p.hidden)); });
        h1.append(b);
      }
      if (type) {
        const t = document.createElement("span");
        t.className = `trade-type ${type.kind}`;
        t.innerHTML = `<b>${type.name}</b> ${type.hold}`;
        h1.after(t);
      }
    });
    if (page === "longpicks") document.title = "Swing picks · Glassview Desk";
  }

  /* ---- Every ticker opens its live chart ---- */
  const chartHref = (s) => `#/charts/${encodeURIComponent(s)}`;
  const chartLink = (s) => `<a class="tk" href="${chartHref(s)}" title="Open the ${s} chart">${s}</a>`;
  const TICKER = /^[A-Z]{1,5}(?:[.-][A-Z])?$/;
  const NOT_TICKERS = new Set(["LONG", "SHORT", "WAIT", "BUY", "SELL", "BULL", "BEAR", "MIX"]);
  const isTicker = (s) => TICKER.test(s) && !NOT_TICKERS.has(s);

  function links() {
    document.querySelectorAll('#tape a[href^="#/analyze/"], #view a[href^="#/analyze/"]').forEach((a) => {
      if (/analyze/i.test(a.title + a.textContent)) return; // explicit "Open Analyze" buttons keep their target
      a.setAttribute("href", a.getAttribute("href").replace("#/analyze/", "#/charts/"));
    });
    view.querySelectorAll('.sym[data-go^="#/analyze/"]').forEach((el) => {
      const s = el.textContent.trim();
      el.removeAttribute("data-go"); el.onclick = null;
      el.innerHTML = chartLink(s);
    });
    // Bold tickers inside text cards, such as "**AVGO** -0.32% 1D"
    view.querySelectorAll(".body b, .news b, .muted b").forEach((b) => {
      const s = b.textContent.trim();
      if (!b.closest("a") && !b.firstElementChild && isTicker(s)) b.innerHTML = chartLink(s);
    });
    // Tickers at the end of a headline's source line, such as "Yahoo · 2h ago · NVDA, AMD"
    view.querySelectorAll(".news .meta i:not([data-nav])").forEach((i) => {
      i.dataset.nav = "1";
      const at = i.textContent.lastIndexOf(" · ");
      const list = at < 0 ? [] : i.textContent.slice(at + 3).split(", ");
      if (!list.length || !list.some(isTicker)) return;
      i.textContent = i.textContent.slice(0, at + 3);
      list.forEach((s, n) => {
        if (n) i.append(", ");
        if (isTicker(s)) i.insertAdjacentHTML("beforeend", chartLink(s)); else i.append(s);
      });
    });
    // Sector tiles list an ETF or their first members
    view.querySelectorAll(".heat .tile .s:not([data-nav])").forEach((el) => {
      el.dataset.nav = "1";
      const list = el.textContent.trim().split(/\s+/);
      if (list.every(isTicker)) el.innerHTML = list.map(chartLink).join(" ");
    });
  }

  let queued = false;
  const refresh = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; heads(); links(); }); };
  const watch = new MutationObserver(refresh);
  [view, tape].forEach((el) => watch.observe(el, { childList: true, subtree: true }));
  // The Leaderboard page is added later by leaders.js
  new MutationObserver((_, o) => {
    const lb = document.getElementById("lbView");
    if (lb) { o.disconnect(); watch.observe(lb, { childList: true, subtree: true }); refresh(); }
  }).observe(main, { childList: true });

  if (!/^#\/?charts/.test(location.hash)) {
    let saved = ""; try { saved = JSON.parse(LS.get("cw.charts")) || ""; } catch { saved = ""; }
    if (/,/.test(saved)) LS.set("gv.chartSet", saved);
  }
  route();
  window.addEventListener("load", keepChartSet);
})();
