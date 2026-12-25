/* Glassview Desk: catalyst cards (#/catalysts and #/catalysts/SYM). Filter by type; each card has its tickers with % moves. */
(() => {
  "use strict";
  const css = `#catView{display:none;padding:24px;max-width:1480px;width:100%}
#catView .cv-head{display:flex;flex-wrap:wrap;gap:16px;align-items:flex-end;margin-bottom:18px}
#catView h1{margin:0;font-size:clamp(26px,3.4vw,40px);line-height:1.08;font-weight:800;letter-spacing:-.02em;text-wrap:balance}
#catView .cv-sub{margin:6px 0 0;color:var(--muted);font-size:14px}
#catView .cv-ctl{margin-left:auto;display:flex;gap:8px;align-items:center;flex-wrap:wrap}
#catView .cv-kpis{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px;margin-bottom:22px}
#catView .cv-kpi{padding:14px 16px;border-radius:18px;background:rgba(255,255,255,.55);border:1px solid var(--edge,rgba(255,255,255,.9));box-shadow:0 10px 30px -18px rgba(15,40,36,.45);backdrop-filter:blur(18px) saturate(150%);-webkit-backdrop-filter:blur(18px) saturate(150%)}
#catView .cv-kpi b{display:block;font-size:28px;line-height:1.1;font-weight:800}
#catView .cv-kpi span{color:var(--muted);font-size:13px}
#catView .cv-bar{display:flex;justify-content:space-between;align-items:baseline;gap:10px;flex-wrap:wrap;margin-bottom:10px}
#catView h2{margin:0;font-size:22px;font-weight:700}
#catView .cv-chips{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px}
#catView .cv-chip{min-height:40px;padding:0 16px;border-radius:999px;border:1px solid var(--edge,rgba(255,255,255,.9));background:rgba(255,255,255,.55);cursor:pointer;font:600 15px Manrope,Inter,sans-serif;color:var(--text)}
#catView .cv-chip[aria-pressed=true]{background:var(--accent);color:#fff;border-color:transparent}
#catView .cv-chip small{opacity:.7;margin-left:4px;font-weight:600}
#catView .cv-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(310px,1fr));gap:14px}
#catView .cv-card{padding:14px 18px 16px;display:flex;flex-direction:column;gap:9px;border-radius:18px;background:rgba(255,255,255,.55);border:1px solid var(--edge,rgba(255,255,255,.9));border-left:4px solid #8a9a95;box-shadow:0 10px 30px -18px rgba(15,40,36,.45);backdrop-filter:blur(18px) saturate(150%);-webkit-backdrop-filter:blur(18px) saturate(150%)}
#catView .cv-card.up{border-left-color:var(--up)}#catView .cv-card.dn{border-left-color:var(--dn)}
#catView .cv-kind{font-size:12px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;color:var(--muted)}
#catView .cv-card h3{margin:0;font-size:17px;line-height:1.32;font-weight:700}
#catView .cv-card.up h3{color:var(--up)}#catView .cv-card.dn h3{color:var(--dn)}
#catView .cv-card p{margin:0;font-size:14px;color:var(--muted);line-height:1.5}
#catView .cv-tks{display:flex;flex-wrap:wrap;gap:6px}
#catView .cv-tk{min-height:32px;padding:0 11px;border-radius:999px;border:1px solid var(--edge,rgba(255,255,255,.9));background:rgba(255,255,255,.8);font:700 13px Manrope,Inter,sans-serif;cursor:pointer;color:var(--text);display:inline-flex;align-items:center;gap:5px}
#catView .cv-tk:hover{border-color:var(--accent)}
#catView .cv-tk .up,#catView .cv-tk .dn{font-weight:600}
#catView .cv-src{font-size:13px;color:var(--muted)}#catView .cv-src a{color:var(--accent)}
#catView .cv-empty{padding:28px;text-align:center;color:var(--muted)}
#catView .cv-note{margin-top:16px;font-size:12px;color:var(--dim)}
@media(max-width:900px){#catView .cv-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}#catView{padding:16px}}`;
  const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
  const view = document.getElementById("view");
  const box = document.createElement("main"); box.id = "catView"; box.className = "view";
  view.parentNode.insertBefore(box, view.nextSibling);

  // The Desk's own catalysts page would also fetch the old text list; answer it instantly instead.
  const realFetch = window.fetch.bind(window);
  window.fetch = (u, o) => {
    const s = typeof u === "string" ? u : (u && u.url) || "";
    if (/[?&]cmd=catalyst(&|$)/.test(s) && /^#\/?catalysts/.test(location.hash)) {
      return Promise.resolve(new Response(JSON.stringify({ embed: { title: "", fields: [] }, asof: Date.now() / 1000 }), { headers: { "content-type": "application/json" } }));
    }
    return realFetch(u, o);
  };

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pct = (v) => (v == null ? "" : `<span class="${v >= 0 ? "up" : "dn"}">${v >= 0 ? "+" : ""}${Number(v).toFixed(1)}%</span>`);
  const safeUrl = (u) => (/^https:\/\//.test(u || "") ? u : "");
  let state = { data: null, kind: "All", sym: "", req: 0 };

  function kpis(d) {
    const tally = {};
    d.cards.forEach((c) => c.syms.forEach((s) => (tally[s] = (tally[s] || 0) + 1)));
    const top = Object.entries(tally).sort((a, b) => b[1] - a[1])[0];
    const k = (v, l, cls = "") => `<div class="cv-kpi"><b class="${cls}">${esc(v)}</b><span>${esc(l)}</span></div>`;
    return `<div class="cv-kpis">${k(d.cards.length, "Catalysts")}${k(d.up, "Bullish", "up")}${k(d.down, "Bearish", "dn")}${k(d.counts.Analyst || 0, "Analyst actions")}${top ? k(top[0], `Most mentioned (${top[1]})`) : k("–", "Most mentioned")}</div>`;
  }

  function card(c) {
    const kind = c.kind === "Analyst" && c.sub && c.sub !== "Analyst" ? `Analyst · ${c.sub}` : c.kind;
    const tks = (c.moves || []).map((m) => `<button class="cv-tk" data-sym="${esc(m.sym)}" title="Analyze ${esc(m.sym)}">${esc(m.sym)} ${pct(m.d1)}</button>`).join("");
    const url = safeUrl(c.url);
    return `<article class="cv-card ${c.tone === "up" ? "up" : c.tone === "dn" ? "dn" : ""}">
      <div class="cv-kind">${esc(kind)}</div><h3>${esc(c.title)}</h3>${c.detail ? `<p>${esc(c.detail)}</p>` : ""}
      ${tks ? `<div class="cv-tks">${tks}</div>` : ""}
      <div class="cv-src">${url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(c.src || "Source")}</a>` : esc(c.src || "")}${c.age ? ` · ${esc(c.age)}` : ""}</div></article>`;
  }

  function grid() {
    const d = state.data;
    const list = state.kind === "All" ? d.cards : d.cards.filter((c) => c.kind === state.kind);
    box.querySelector("#cvN").textContent = `${list.length} of ${d.cards.length}`;
    box.querySelectorAll(".cv-chip").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.k === state.kind)));
    box.querySelector("#cvGrid").innerHTML = list.map(card).join("") || `<div class="cv-empty">No ${esc(state.kind)} catalysts right now.</div>`;
  }

  function render(d, asof) {
    state.data = d;
    if (state.kind !== "All" && !d.counts[state.kind]) state.kind = "All";
    const t = new Date((asof || Date.now() / 1000) * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    const chips = ["All", ...d.kinds].map((k) => `<button class="cv-chip" data-k="${esc(k)}" aria-pressed="false">${esc(k)}<small>${k === "All" ? d.cards.length : d.counts[k]}</small></button>`).join("");
    box.querySelector("#cvBody").innerHTML = kpis(d) +
      `<div class="cv-bar"><h2>${d.ticker ? esc(d.ticker) + " catalysts" : "Today's catalysts"}</h2><span class="cv-src" id="cvN"></span></div>
       <div class="cv-chips">${chips}</div><div class="cv-grid" id="cvGrid"></div>
       <div class="cv-note">Analyst actions from the last 3 days and headlines from the last 30 hours, across ${d.scanned} watchlist tickers${d.ticker ? "" : " plus the market news feed"}. ${esc(d.sources)}. Updated ${esc(t)}. Ticker moves are today's change (pre-market before the open). Not financial advice.</div>`;
    box.querySelector("#cvSub").textContent = `${d.cards.length} catalysts · ${d.up} bullish · ${d.down} bearish · updated ${t}`;
    box.querySelectorAll(".cv-chip").forEach((b) => b.addEventListener("click", () => { state.kind = b.dataset.k; grid(); }));
    box.querySelector("#cvGrid").addEventListener("click", (e) => { const b = e.target.closest(".cv-tk"); if (b) location.hash = `#/analyze/${b.dataset.sym}`; });
    grid();
  }

  async function load(sym, fresh) {
    const my = ++state.req;
    box.querySelector("#cvBody").innerHTML = `<div class="loading-note"><span class="spin"></span>Gathering today's catalysts… <span class="dim">usually 5–15s</span></div><div class="cv-grid">${'<div class="skel" style="height:190px;border-radius:18px"></div>'.repeat(6)}</div>`;
    const q = new URLSearchParams({ cmd: "catalyst-cards" });
    if (sym) q.set("ticker", sym);
    if (fresh) q.set("fresh", "1");
    try {
      const r = await realFetch(`/api/desk?${q}`, { credentials: "same-origin" });
      if (r.status === 401) { location.href = "/login?next=" + encodeURIComponent("/desk" + location.hash); return; }
      const j = await r.json();
      if (!r.ok || j.error) throw new Error(j.error || `HTTP ${r.status}`);
      if (my === state.req) render(j.data, j.asof);
    } catch (e) {
      if (my === state.req) box.querySelector("#cvBody").innerHTML = `<div class="card error"><b>Couldn't load catalysts.</b><div class="small">${esc(e.message || e)}</div></div>`;
    }
  }

  function shell(sym) {
    box.innerHTML = `<div class="cv-head"><div><h1>${sym ? esc(sym) + " catalysts" : "Catalysts"}</h1><p class="cv-sub" id="cvSub">Upgrades, downgrades and target changes, plus deals, product news, policy, corporate and financing headlines.</p></div>
      <div class="cv-ctl"><input class="input" id="cvSym" placeholder="Ticker (optional)" maxlength="10" value="${esc(sym)}"><button class="btn primary" id="cvGo">Load</button><button class="btn" id="cvRefresh">↻ Refresh</button></div></div>
      <div id="cvBody"></div>`;
    const go = () => { const t = box.querySelector("#cvSym").value.trim().toUpperCase().replace(/[^A-Z0-9.^-]/g, ""); location.hash = `#/catalysts${t ? "/" + t : ""}`; };
    box.querySelector("#cvGo").addEventListener("click", go);
    box.querySelector("#cvSym").addEventListener("keydown", (e) => e.key === "Enter" && go());
    box.querySelector("#cvRefresh").addEventListener("click", () => load(sym, true));
  }

  function route() {
    const [page, arg] = location.hash.replace(/^#\/?/, "").split("/");
    if (page !== "catalysts") { box.style.display = "none"; if (view.dataset.cvHid) { view.style.display = ""; delete view.dataset.cvHid; } return; }
    view.style.display = "none"; view.dataset.cvHid = "1"; box.style.display = "block";
    let sym = ""; try { sym = decodeURIComponent(arg || "").toUpperCase().replace(/[^A-Z0-9.^-]/g, ""); } catch { sym = ""; }
    if (state.sym !== sym || !box.innerHTML) { state.sym = sym; state.kind = "All"; shell(sym); load(sym, false); }
    window.scrollTo(0, 0);
  }
  window.addEventListener("hashchange", route);
  route();
})();
