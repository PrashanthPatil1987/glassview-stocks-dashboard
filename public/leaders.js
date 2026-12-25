/* Glassview Desk: Leaderboard page (#/leaders). */
(() => {
  "use strict";
  const view = document.getElementById("view");
  const nav = document.getElementById("nav");
  if (!view || !nav) return;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pct = (v, d = 2) => (v == null ? "–" : (v >= 0 ? "+" : "") + Number(v).toFixed(d) + "%");
  const cls = (v) => (v == null ? "" : v >= 0 ? "up" : "dn");
  const num = (v) => (v == null ? "–" : v >= 1000 ? Number(v).toFixed(1) : Number(v).toFixed(2));

  const st = document.createElement("style");
  st.textContent = `#lbView[hidden]{display:none}
#lbView .lvl{display:inline-flex;flex-direction:column;align-items:flex-end;margin-left:10px;line-height:1.25}
#lbView .lvl small{color:var(--dim);font:500 10px Inter,sans-serif}
#lbView .lvl.near b{color:var(--warn)}
#lbView .tag{display:inline-block;font:600 11px Inter,sans-serif;padding:2px 8px;border-radius:999px;background:var(--panel-2);color:var(--muted)}
#lbView .tag.lead{background:var(--up-bg);color:var(--up)}
#lbView .tag.near{background:var(--warn-bg);color:var(--warn)}
#lbView .tag.ext{background:rgba(124,92,255,.15);color:#a995ff}
#lbView .rules{font-size:13px;color:var(--muted);line-height:1.6}
#lbView .rules b{color:var(--text)}
#lbView td a{color:inherit}`;
  document.head.appendChild(st);

  const page = document.createElement("main");
  page.id = "lbView"; page.className = "view"; page.hidden = true; page.tabIndex = -1;
  view.parentNode.insertBefore(page, view.nextSibling);

  const lnav = document.createElement("nav");
  lnav.id = "lbNav";
  lnav.innerHTML = '<div class="group">Leaders</div><a href="#/leaders"><span class="ic">★</span>Leaderboard</a>';
  nav.parentNode.insertBefore(lnav, nav);

  let gen = 0;

  function sectorTable(d) {
    const rows = d.sectors.map((s) => `<tr>
      <td><b>${esc(s.etf)}</b> <span class="dim">${esc(s.name)}</span> ${s.leading ? '<span class="tag lead">Leading</span>' : ""}</td>
      <td class="num ${cls(s.day)}">${pct(s.day)}</td><td class="num ${cls(s.w1)}">${pct(s.w1)}</td>
      <td class="num ${cls(s.m1)}">${pct(s.m1)}</td><td class="num ${cls(s.m3)}">${pct(s.m3)}</td>
      <td class="num ${cls(s.rs_spy_1m)}">${pct(s.rs_spy_1m)}</td><td class="num ${cls(s.rs_spy_3m)}">${pct(s.rs_spy_3m)}</td>
      <td class="${s.above50 ? "up" : "dn"}">${s.above50 ? "Above" : "Below"}</td></tr>`).join("");
    return `<div class="card flush table-wrap"><table><thead><tr><th>Sector</th><th class="num">Today</th><th class="num">1 week</th><th class="num">1 month</th>
      <th class="num">3 months</th><th class="num">vs SPY 1M</th><th class="num">vs SPY 3M</th><th>50 EMA</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  function levelsCell(r) {
    return r.levels.map((l) => {
      const near = Math.abs(l.dist) <= (r.atr && r.price ? (0.5 * r.atr / r.price) * 100 : 1);
      return `<span class="lvl${near ? " near" : ""}" title="Add zone ${num(l.zone[0])} to ${num(l.zone[1])}"><small>${esc(l.name)}</small><b>${num(l.price)}</b><small>${pct(l.dist, 1)} away</small></span>`;
    }).join("");
  }

  function boardTable(d) {
    if (!d.board.length) return `<div class="card dim">No stocks qualify right now. A stock joins when its sector is leading, it closes above its 50 EMA, and it beats both SPY and QQQ over 1 and 3 months.</div>`;
    const rows = d.board.map((r, i) => {
      const tag = /^Near/.test(r.setup) ? "near" : /^Extended/.test(r.setup) ? "ext" : "";
      return `<tr>
        <td class="num dim">${i + 1}</td>
        <td><a href="#/analyze/${esc(r.sym)}" title="Open the chart and analysis"><b>${esc(r.sym)}</b></a><div class="dim small">${esc(r.name)}</div></td>
        <td><b>${esc(r.sector)}</b><div class="dim small">${esc(r.sector_name)}</div></td>
        <td class="num">${num(r.price)}<div class="small ${cls(r.day)}">${pct(r.day)}</div></td>
        <td class="num ${cls(r.rs.spy_1m)}">${pct(r.rs.spy_1m, 1)}<div class="small ${cls(r.rs.spy_3m)}">${pct(r.rs.spy_3m, 1)} 3M</div></td>
        <td class="num ${cls(r.rs.qqq_1m)}">${pct(r.rs.qqq_1m, 1)}<div class="small ${cls(r.rs.qqq_3m)}">${pct(r.rs.qqq_3m, 1)} 3M</div></td>
        <td class="num" style="white-space:nowrap">${levelsCell(r)}</td>
        <td><span class="tag ${tag}">${esc(r.setup)}</span>${r.note ? `<div class="small warn" style="margin-top:4px">${esc(r.note)}</div>` : ""}</td>
        <td class="num dn">${num(r.exit_below)}<div class="small dim">close below</div></td>
        <td class="num">${esc(r.added || "")}<div class="small ${cls(r.since)}">${pct(r.since, 1)} since</div></td></tr>`;
    }).join("");
    return `<div class="card flush table-wrap"><table><thead><tr><th class="num">#</th><th>Ticker</th><th>Sector</th><th class="num">Price</th>
      <th class="num">RS vs SPY<br>1M / 3M</th><th class="num">RS vs QQQ<br>1M / 3M</th><th class="num">Add levels (10 / 21 / 50 EMA)</th>
      <th>Setup</th><th class="num">Exit if</th><th class="num">On board since</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  function exitedTable(d) {
    if (!d.exited.length) return "";
    return `<div class="card" style="margin-top:16px"><h3>Exited the board</h3><div class="table-wrap"><table><thead><tr><th>Ticker</th><th>Exited</th>
      <th class="num">Added at</th><th class="num">Exit price</th><th>Reason</th></tr></thead><tbody>${d.exited.slice(0, 15).map((x) => `<tr>
      <td><a href="#/analyze/${esc(x.sym)}"><b>${esc(x.sym)}</b></a></td><td class="dim">${esc(x.date)}</td><td class="num">${num(x.added_price)}</td>
      <td class="num">${num(x.exit_price)}</td><td class="dn">${esc(x.reason)}</td></tr>`).join("")}</tbody></table></div></div>`;
  }

  async function render(fresh) {
    const my = ++gen;
    page.innerHTML = `<div class="page-head"><div><h1>Leaderboard</h1><p>Leaders in the leading sectors: above the 50 EMA and beating both SPY and QQQ. Add near the 10, 21 or 50 EMA. A daily close below the 50 EMA takes a stock off the board.</p></div>
      <div class="controls"><button class="btn" id="lbRefresh">↻ Refresh</button></div></div><div id="lbBody"><div class="card dim">Scanning ~160 stocks and 11 sectors… (10–20s)</div></div>`;
    page.querySelector("#lbRefresh").addEventListener("click", () => render(true));
    try {
      const r = await fetch(`/api/desk?cmd=leaders${fresh ? "&fresh=1" : ""}`, { credentials: "same-origin" });
      const j = await r.json().catch(() => ({}));
      if (my !== gen) return;
      if (!r.ok) throw new Error(j.error || `Couldn't load the leaderboard (${r.status})`);
      const d = j.data, b = d.bench;
      const when = j.asof ? new Date(j.asof * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
      page.querySelector("#lbBody").innerHTML = `
        <div class="grid g2" style="margin-bottom:16px">
          <div class="card"><h3>Benchmarks</h3><div class="body">
            <p><b>SPY</b> 1W <span class="${cls(b.SPY.w1)}">${pct(b.SPY.w1)}</span> · 1M <span class="${cls(b.SPY.m1)}">${pct(b.SPY.m1)}</span> · 3M <span class="${cls(b.SPY.m3)}">${pct(b.SPY.m3)}</span></p>
            <p><b>QQQ</b> 1W <span class="${cls(b.QQQ.w1)}">${pct(b.QQQ.w1)}</span> · 1M <span class="${cls(b.QQQ.m1)}">${pct(b.QQQ.m1)}</span> · 3M <span class="${cls(b.QQQ.m3)}">${pct(b.QQQ.m3)}</span></p>
            <p>Leading sectors: <b>${d.leading.map(esc).join(", ") || "none"}</b></p>
            <p class="stamp">${j.cached ? "Cached · " : ""}updated ${esc(when)} · ${d.board.length} on the board from ${d.universe} stocks</p></div></div>
          <div class="card rules"><h3>Rules</h3>
            <div><b>Join:</b> sector is leading (beats SPY over 1M and 3M and holds its 50 EMA), stock closes above its 50 EMA, and beats both SPY and QQQ over 1M and 3M.</div>
            <div><b>Add:</b> near the 10 EMA (strongest trend), the 21 EMA (normal pullback) or the 50 EMA (deepest add). Levels within half an ATR are highlighted.</div>
            <div><b>Exit:</b> a daily close below the 50 EMA. A stock stays on the board while it holds the 50 EMA, with a note if its sector or strength fades.</div></div>
        </div>
        ${boardTable(d)}
        <div class="card" style="margin-top:16px;padding:0;border:0;background:none;box-shadow:none"><h3 style="margin:0 0 10px">Sector performance</h3>${sectorTable(d)}</div>
        ${exitedTable(d)}
        <p class="small dim" style="margin-top:12px">For educational and informational purposes only. Not financial advice.</p>`;
    } catch (e) {
      if (my === gen) page.querySelector("#lbBody").innerHTML = `<div class="card error">${esc(e.message || e)}</div>`;
    }
  }

  function update() {
    const pageId = location.hash.replace(/^#\/?/, "").split("/")[0];
    const on = pageId === "leaders";
    lnav.querySelector("a").classList.toggle("active", on);
    if (!on) { page.hidden = true; view.style.display = ""; return; }
    nav.querySelectorAll("a.active").forEach((a) => a.classList.remove("active"));
    view.style.display = "none"; page.hidden = false;
    document.title = "Leaderboard · Glassview Desk";
    window.scrollTo(0, 0);
    render(false);
  }
  window.addEventListener("hashchange", update);
  update();
})();
