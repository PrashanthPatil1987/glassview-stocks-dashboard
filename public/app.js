const MODE_CONFIG = {
  top20: {
    mark: "G20",
    title: "Glassview 20",
    subtitle: "Daily Top 20 Equities · Technicals, Catalysts, Sentiment & OI",
    fetchUrl: "/api/stocks",
    refreshUrl: "/api/daily-refresh",
    briefBadge: "Daily Task Brief",
    defaultQuickFilter: "all",
    defaultSort: "rank",
    quickOptions: [
      ["all", "All Statuses"],
      ["unreviewed", "Unreviewed Today"],
      ["near_support", "Near Support (≤2.5%)"],
      ["near_resistance", "Near Resistance (≤2.5%)"],
      ["bullish_stack", "Full Bullish EMA Stack"],
    ],
    sortOptions: [
      ["rank", "Sort: Market Cap Rank"],
      ["change_desc", "Sort: Top Gainers"],
      ["change_asc", "Sort: Top Losers"],
      ["sentiment_desc", "Sort: Highest Sentiment"],
      ["rr_desc", "Sort: Best Risk / Reward"],
      ["oi_desc", "Sort: Highest Options OI"],
    ],
  },
  momentum: {
    mark: "MOM",
    title: "Momentum Stocks",
    subtitle: "Multi-Cap Catalyst Movers (±2%+) · Sector Strength & Hold/GEX Levels",
    fetchUrl: "/api/momentum",
    refreshUrl: "/api/momentum-refresh",
    briefBadge: "Momentum Catalyst Brief",
    defaultQuickFilter: "move_2pct",
    defaultSort: "abs_move_desc",
    quickOptions: [
      ["move_2pct", "±2%+ Catalyst Movers"],
      ["pos_2pct", "Positive Catalyst (+2%+)"],
      ["neg_2pct", "Negative Catalyst (-2%-)"],
      ["beating_sector", "Outperforming Sector"],
      ["hold_only", "Previous Hold Levels (No GEX)"],
      ["all", "All Watchlist"],
      ["unreviewed", "Unreviewed Today"],
    ],
    sortOptions: [
      ["abs_move_desc", "Sort: Biggest Move (|%|)"],
      ["change_desc", "Sort: Top Gainers (+%)"],
      ["change_asc", "Sort: Biggest Drops (-%)"],
      ["rs_desc", "Sort: Strongest vs Sector"],
      ["rs_asc", "Sort: Weakest vs Sector"],
      ["rr_desc", "Sort: Best Risk / Reward"],
    ],
  },
};

const initialHash = window.location.hash;
const initialMode = initialHash === "#momentum" ? "momentum" : "top20";
const initialView = initialHash === "#multichart" ? "multichart" : "grid";

const state = {
  mode: initialMode,
  datasets: { top20: null, momentum: null },
  payload: null,
  stocks: [],
  journal: { date: "", reviewed: [], notes: {} },
  sector: "All",
  capFilter: "all",
  search: "",
  quickFilter: MODE_CONFIG[initialMode].defaultQuickFilter,
  sortBy: MODE_CONFIG[initialMode].defaultSort,
  viewMode: initialView,
  selectedTicker: null,
  emaVisibility: {
    ema10: true,
    ema21: true,
    ema50: true,
    ema200: true,
    levels: true,
  },
};

const fmtPrice = (n) => {
  const num = Number(n);
  const digits = Math.abs(num) < 10 ? 2 : 2;
  return "$" + num.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
};

const fmtNum = (n) => Number(n).toLocaleString("en-US");

const fmtCompactOI = (n) => {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(2) + "M";
  if (n >= 1_000) return (n / 1_000).toFixed(0) + "K";
  return String(n);
};

const fmtCap = (b) => (b >= 1000 ? `$${(b / 1000).toFixed(2)}T` : b < 1 ? `$${Math.round(b * 1000)}M` : `$${b}B`);

const escapeHtml = (str) =>
  String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

function syncModeChrome() {
  const cfg = MODE_CONFIG[state.mode];
  document.getElementById("brandMark").textContent = cfg.mark;
  document.getElementById("brandTitle").textContent = cfg.title;
  document.getElementById("brandSubtitle").textContent = cfg.subtitle;
  document.getElementById("briefBadge").textContent = cfg.briefBadge;

  document.querySelectorAll(".mode-tab").forEach((tab) => {
    const selected = tab.dataset.mode === state.mode;
    tab.setAttribute("aria-selected", selected ? "true" : "false");
    tab.tabIndex = selected ? 0 : -1;
  });

  const capEl = document.getElementById("capFilterSelect");
  capEl.classList.toggle("hidden", state.mode !== "momentum");
  capEl.value = state.capFilter;

  const qf = document.getElementById("quickFilterSelect");
  qf.innerHTML = cfg.quickOptions.map(([v, label]) => `<option value="${v}">${label}</option>`).join("");
  qf.value = state.quickFilter;

  const ss = document.getElementById("sortSelect");
  ss.innerHTML = cfg.sortOptions.map(([v, label]) => `<option value="${v}">${label}</option>`).join("");
  ss.value = state.sortBy;
}

async function switchMode(nextMode) {
  if (nextMode === state.mode) return;
  state.mode = nextMode;
  state.sector = "All";
  state.capFilter = "all";
  state.search = "";
  document.getElementById("searchInput").value = "";
  state.quickFilter = MODE_CONFIG[nextMode].defaultQuickFilter;
  state.sortBy = MODE_CONFIG[nextMode].defaultSort;
  window.history.replaceState(null, "", nextMode === "momentum" ? "#momentum" : "#top20");
  syncModeChrome();

  const cached = state.datasets[nextMode];
  if (cached) {
    applyPayload(cached, nextMode);
  } else {
    document.getElementById("stocksContainer").innerHTML =
      `<div class="glass-panel empty-state">Loading ${escapeHtml(MODE_CONFIG[nextMode].title)}...</div>`;
  }
  try {
    await fetchActiveMode(nextMode);
  } catch (err) {
    if (state.mode === nextMode) {
      document.getElementById("stocksContainer").innerHTML =
        `<div class="glass-panel empty-state">Unable to load ${escapeHtml(MODE_CONFIG[nextMode].title)}: ${escapeHtml(err.message)}.</div>`;
    }
  }
}

async function fetchActiveMode(mode = state.mode) {
  const cfg = MODE_CONFIG[mode];
  const res = await fetch(cfg.fetchUrl);
  if (!res.ok) throw new Error(`Failed to load ${cfg.title}`);
  const data = await res.json();
  state.datasets[mode] = data;
  if (state.mode === mode) {
    applyPayload(data, mode);
  }

  // Immediately pull live quotes if data isn't live yet or is >60s old
  const ageMs = data.generated_at ? Date.now() - Date.parse(data.generated_at) : Infinity;
  const totalCount = (data.stocks || []).length || 20;
  if (document.getElementById("liveFetchToggle").checked && (data.live_count < totalCount || ageMs > 60_000)) {
    refreshStocks(true, true, mode);
  }
}

async function refreshStocks(live, silent = false, targetMode = state.mode) {
  const cfg = MODE_CONFIG[targetMode];
  const btn = document.getElementById("refreshBtn");
  if (!silent) {
    btn.disabled = true;
    btn.querySelector("span:last-child").textContent = live ? "Syncing Live..." : "Refreshing...";
  }
  try {
    const res = await fetch(cfg.refreshUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ live }),
    });
    if (res.ok) {
      const data = await res.json();
      state.datasets[targetMode] = data;
      if (state.mode === targetMode) {
        applyPayload(data, targetMode);
      }
    }
  } finally {
    if (!silent) {
      btn.disabled = false;
      btn.querySelector("span:last-child").textContent = "Run Daily Refresh";
    }
  }
}

function loadLocalJournal(dateStr) {
  try {
    const raw = localStorage.getItem(`glassview_journal:${dateStr}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && parsed.date === dateStr ? parsed : null;
  } catch {
    return null;
  }
}

function saveLocalJournal(journal) {
  if (!journal || !journal.date) return;
  try {
    localStorage.setItem(`glassview_journal:${journal.date}`, JSON.stringify(journal));
  } catch {
    // Ignore storage quota errors
  }
}

function mergeJournals(serverJournal, localJournal) {
  if (!localJournal) return serverJournal;
  const serverHasData =
    (serverJournal.reviewed && serverJournal.reviewed.length > 0) ||
    (serverJournal.notes && Object.keys(serverJournal.notes).length > 0);
  return serverHasData ? serverJournal : localJournal;
}

function applyPayload(data, mode = state.mode) {
  if (mode !== state.mode) return;
  state.payload = data;
  state.stocks = data.stocks || [];
  // In Momentum mode, fall back gracefully to 'all' if live market currently has 0 ±2% movers
  if (
    state.mode === "momentum" &&
    state.quickFilter === "move_2pct" &&
    state.stocks.length > 0 &&
    !state.stocks.some((s) => s.meets_move_threshold)
  ) {
    state.quickFilter = "all";
    document.getElementById("quickFilterSelect").value = "all";
  }
  const serverJournal = data.journal || { date: data.task_date, reviewed: [], notes: {} };
  const localJournal = loadLocalJournal(serverJournal.date || data.task_date);
  state.journal = mergeJournals(serverJournal, localJournal);
  saveLocalJournal(state.journal);
  renderSummary();
  renderSectorPills();
  renderStocks();
  if (state.selectedTicker) {
    const active = state.stocks.find((s) => s.ticker === state.selectedTicker);
    if (active) renderModal(active);
  }
}

function renderSummary() {
  const p = state.payload;
  if (!p) return;
  const s = p.summary;

  const updatedTime = p.generated_at
    ? new Date(p.generated_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
    : "";
  document.getElementById("taskDateText").textContent = `Daily Task · ${p.task_date}${updatedTime ? " · " + updatedTime : ""}`;
  const tickerSet = new Set(state.stocks.map((st) => st.ticker));
  const reviewedCount = (state.journal.reviewed || []).filter((t) => tickerSet.has(t)).length;
  document.getElementById("reviewedCounter").textContent = `${reviewedCount} / ${s.total_stocks}`;

  if (state.mode === "momentum") {
    document.getElementById("kpi1Label").textContent = "Catalyst Movers (±2%+)";
    document.getElementById("kpiBullish").textContent = `${s.qualifying_2pct_count} / ${s.total_stocks}`;
    document.getElementById("kpiMode").textContent = `${s.positive_2pct_count} Up (+2%+) · ${s.negative_2pct_count} Down (-2%-)`;

    document.getElementById("kpi2Label").textContent = "Beating Sector Strength";
    document.getElementById("kpiAbove200").textContent = `${s.beating_sector_count} / ${s.total_stocks}`;
    document.getElementById("kpi2Sub").textContent = "Positive Relative Strength vs ETF";

    document.getElementById("kpi3Label").textContent = "Cap Mix (S / M / L)";
    const caps = s.cap_counts || {};
    document.getElementById("kpiAvgSent").textContent =
      `${caps["Small Cap"] || 0}S · ${caps["Mid Cap"] || 0}M · ${caps["Large Cap"] || 0}L`;
    document.getElementById("kpi3Sub").textContent = "Small / Mid / Large Cap Watchlist";

    document.getElementById("kpi4Label").textContent = "Level Basis (GEX / Hold)";
    document.getElementById("kpiTotalOI").textContent = `${s.gex_levels_count} / ${s.hold_levels_count}`;
    document.getElementById("kpi4Sub").textContent = `${p.data_mode} · Hold Fallback`;
  } else {
    document.getElementById("kpi1Label").textContent = "Bullish Sentiment (≥70)";
    document.getElementById("kpiBullish").textContent = `${s.bullish_count} / ${s.total_stocks}`;
    document.getElementById("kpiMode").textContent = p.data_mode;

    document.getElementById("kpi2Label").textContent = "Above 200-Day EMA";
    document.getElementById("kpiAbove200").textContent = `${s.above_200ema_count} / ${s.total_stocks}`;
    document.getElementById("kpi2Sub").textContent = "Primary Trend Breadth";

    document.getElementById("kpi3Label").textContent = "Avg Composite Sentiment";
    document.getElementById("kpiAvgSent").textContent = `${s.avg_sentiment} / 100`;
    document.getElementById("kpi3Sub").textContent = "0–100 Analyst + Flow Score";

    document.getElementById("kpi4Label").textContent = "Aggregate Top-20 OI";
    document.getElementById("kpiTotalOI").textContent = `${s.total_oi_millions}M`;
    document.getElementById("kpi4Sub").textContent = "Total Active Options Contracts";
  }
  document.getElementById("dailyBriefText").textContent = s.daily_brief;
}

function renderSectorPills() {
  const counts = { All: state.stocks.length };
  for (const st of state.stocks) {
    const key = state.mode === "momentum" ? st.catalyst_type : st.sector;
    counts[key] = (counts[key] || 0) + 1;
  }
  const container = document.getElementById("sectorPills");
  container.innerHTML = Object.entries(counts)
    .map(
      ([sec, count]) => `
      <button type="button" class="sector-pill ${state.sector === sec ? "active" : ""}" data-sector="${escapeHtml(sec)}">
        ${escapeHtml(sec)} (${count})
      </button>`
    )
    .join("");

  container.querySelectorAll(".sector-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.sector = btn.dataset.sector;
      renderSectorPills();
      renderStocks();
    });
  });
}

function getFilteredStocks() {
  const reviewedSet = new Set(state.journal.reviewed || []);
  const q = state.search.trim().toLowerCase();

  const filtered = state.stocks.filter((s) => {
    const groupKey = state.mode === "momentum" ? s.catalyst_type : s.sector;
    if (state.sector !== "All" && groupKey !== state.sector) return false;
    if (state.mode === "momentum" && state.capFilter !== "all" && s.cap_tier !== state.capFilter) return false;

    if (state.quickFilter === "unreviewed" && reviewedSet.has(s.ticker)) return false;
    if (state.quickFilter === "near_support" && s.levels.dist_s1_pct > 2.5) return false;
    if (state.quickFilter === "near_resistance" && s.levels.dist_r1_pct > 2.5) return false;
    if (state.quickFilter === "bullish_stack" && !s.emas.stack_label.includes("Full Bullish")) return false;

    if (state.quickFilter === "move_2pct" && !s.meets_move_threshold) return false;
    if (state.quickFilter === "pos_2pct" && (s.effective_change_pct ?? s.change_pct) < 2.0) return false;
    if (state.quickFilter === "neg_2pct" && (s.effective_change_pct ?? s.change_pct) > -2.0) return false;
    if (state.quickFilter === "beating_sector" && (s.sector_comparison?.relative_strength_pct ?? 0) <= 0) return false;
    if (state.quickFilter === "hold_only" && s.level_profile?.gex_available) return false;

    if (q) {
      const hay = `${s.ticker} ${s.name} ${s.sector} ${s.cap_tier || ""} ${s.catalyst_type || ""} ${s.catalyst.headline} ${s.technicals.signal}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const sorters = {
    rank: (a, b) => a.rank - b.rank,
    abs_move_desc: (a, b) => Math.abs(b.effective_change_pct ?? b.change_pct) - Math.abs(a.effective_change_pct ?? a.change_pct),
    change_desc: (a, b) => (b.effective_change_pct ?? b.change_pct) - (a.effective_change_pct ?? a.change_pct),
    change_asc: (a, b) => (a.effective_change_pct ?? a.change_pct) - (b.effective_change_pct ?? b.change_pct),
    rs_desc: (a, b) => (b.sector_comparison?.relative_strength_pct ?? 0) - (a.sector_comparison?.relative_strength_pct ?? 0),
    rs_asc: (a, b) => (a.sector_comparison?.relative_strength_pct ?? 0) - (b.sector_comparison?.relative_strength_pct ?? 0),
    sentiment_desc: (a, b) => b.sentiment.score - a.sentiment.score,
    rr_desc: (a, b) => b.levels.risk_reward - a.levels.risk_reward,
    oi_desc: (a, b) => b.oi.total_oi - a.oi.total_oi,
  };
  return filtered.sort(sorters[state.sortBy] || sorters.rank);
}

function srPositionPct(s) {
  const min = s.levels.s2;
  const max = s.levels.r2;
  const pct = ((s.price - min) / Math.max(0.01, max - min)) * 100;
  return Math.max(2, Math.min(98, pct));
}

function srMarkerPct(val, s) {
  const min = s.levels.s2;
  const max = s.levels.r2;
  const pct = ((val - min) / Math.max(0.01, max - min)) * 100;
  return Math.max(4, Math.min(96, pct));
}

function capClass(tier) {
  if (tier === "Small Cap") return "small";
  if (tier === "Mid Cap") return "mid";
  return "";
}

function renderStocks() {
  const container = document.getElementById("stocksContainer");

  // Sync topbar Multi-Chart tab and view toggle buttons
  document.querySelectorAll(".view-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.view === state.viewMode);
  });
  const mcTab = document.getElementById("tabMultiChart");
  if (mcTab) {
    const isMC = state.viewMode === "multichart";
    mcTab.setAttribute("aria-selected", isMC ? "true" : "false");
    mcTab.tabIndex = isMC ? 0 : -1;
    if (isMC) {
      document.querySelectorAll(".mode-tab[data-mode]").forEach((t) => {
        t.setAttribute("aria-selected", "false");
        t.tabIndex = -1;
      });
    }
  }

  if (state.viewMode === "multichart" && window.GVMultiChart) {
    window.GVMultiChart.render(container);
    return;
  }
  if (window.GVMultiChart) window.GVMultiChart.deactivate();

  const list = getFilteredStocks();
  const reviewedSet = new Set(state.journal.reviewed || []);
  const isMomentum = state.mode === "momentum";

  if (!list.length) {
    container.removeAttribute("role");
    container.removeAttribute("tabindex");
    container.removeAttribute("aria-label");
    container.className = "stocks-grid";
    container.innerHTML = `<div class="glass-panel empty-state">No stocks match the current filter. Try clearing search or switching filters.</div>`;
    return;
  }

  if (state.viewMode === "table") {
    container.className = "glass-panel matrix-wrap";
    container.setAttribute("role", "region");
    container.setAttribute("tabindex", "0");
    container.setAttribute("aria-label", isMomentum ? "Momentum Stocks Matrix" : "Glassview 20 Matrix");
    container.innerHTML = isMomentum
      ? `
      <table class="matrix-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Ticker</th>
            <th>Cap Tier</th>
            <th>Price</th>
            <th>Move %</th>
            <th>Sector ETF</th>
            <th>Rel Strength</th>
            <th>Catalyst Type</th>
            <th>Support S1</th>
            <th>Resistance R1</th>
            <th>Level Basis</th>
            <th>Daily</th>
          </tr>
        </thead>
        <tbody>
          ${list
            .map((s) => {
              const effChg = s.effective_change_pct ?? s.change_pct;
              const isPos = effChg >= 0;
              const isDone = reviewedSet.has(s.ticker);
              const sc = s.sector_comparison || {};
              const rs = sc.relative_strength_pct ?? 0;
              const rsPos = rs >= 0;
              const lp = s.level_profile || {};
              return `
              <tr class="matrix-row" data-ticker="${escapeHtml(s.ticker)}">
                <td>${s.rank}</td>
                <td><strong>${escapeHtml(s.ticker)}</strong> <span class="company-sub">${escapeHtml(s.name)}</span></td>
                <td><span class="cap-tag ${capClass(s.cap_tier)}">${escapeHtml(s.cap_tier || "")}</span></td>
                <td><strong>${fmtPrice(s.price)}</strong></td>
                <td><span class="change-pill ${isPos ? "pos" : "neg"}">${isPos ? "+" : ""}${effChg.toFixed(2)}%</span></td>
                <td>${escapeHtml(sc.etf || "")} (${sc.sector_change_pct >= 0 ? "+" : ""}${(sc.sector_change_pct ?? 0).toFixed(2)}%)</td>
                <td><span class="rs-badge ${rsPos ? "pos" : "neg"}">${rsPos ? "+" : ""}${rs.toFixed(2)}%</span></td>
                <td><span class="catalyst-type-tag ${s.catalyst_bias === "Negative" ? "neg" : "pos"}">${escapeHtml(s.catalyst_type || "")}</span></td>
                <td class="sr-s">${fmtPrice(s.levels.s1)} (-${s.levels.dist_s1_pct}%)</td>
                <td class="sr-r">${fmtPrice(s.levels.r1)} (+${s.levels.dist_r1_pct}%)</td>
                <td><span class="level-basis-chip ${lp.gex_available ? "gex" : "hold"}">${escapeHtml(lp.level_source || "Prev Hold Levels")}</span></td>
                <td>
                  <button type="button" class="review-toggle-btn ${isDone ? "done" : ""}" data-review-ticker="${escapeHtml(s.ticker)}">
                    ${isDone ? "&#x2713; Done" : "Mark"}
                  </button>
                </td>
              </tr>`;
            })
            .join("")}
        </tbody>
      </table>`
      : `
      <table class="matrix-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Ticker</th>
            <th>Price</th>
            <th>Day %</th>
            <th>Support S1</th>
            <th>Resistance R1</th>
            <th>EMA 10 / 21 / 50 / 200</th>
            <th>Sentiment</th>
            <th>Total OI (PCR)</th>
            <th>Catalyst</th>
            <th>Daily</th>
          </tr>
        </thead>
        <tbody>
          ${list
            .map((s) => {
              const isPos = s.change_pct >= 0;
              const isDone = reviewedSet.has(s.ticker);
              return `
              <tr class="matrix-row" data-ticker="${escapeHtml(s.ticker)}">
                <td>${s.rank}</td>
                <td><strong>${escapeHtml(s.ticker)}</strong> <span class="company-sub">${escapeHtml(s.name)}</span></td>
                <td><strong>${fmtPrice(s.price)}</strong></td>
                <td><span class="change-pill ${isPos ? "pos" : "neg"}">${isPos ? "+" : ""}${s.change_pct.toFixed(2)}%</span></td>
                <td class="sr-s">${fmtPrice(s.levels.s1)} (-${s.levels.dist_s1_pct}%)</td>
                <td class="sr-r">${fmtPrice(s.levels.r1)} (+${s.levels.dist_r1_pct}%)</td>
                <td>${fmtPrice(s.emas.ema10)} / ${fmtPrice(s.emas.ema21)} / ${fmtPrice(s.emas.ema50)} / ${fmtPrice(s.emas.ema200)}</td>
                <td><strong>${s.sentiment.score}</strong> (${escapeHtml(s.sentiment.label)})</td>
                <td>${fmtCompactOI(s.oi.total_oi)} (${s.oi.pcr})</td>
                <td>${escapeHtml(s.catalyst.next_event)}</td>
                <td>
                  <button type="button" class="review-toggle-btn ${isDone ? "done" : ""}" data-review-ticker="${escapeHtml(s.ticker)}">
                    ${isDone ? "&#x2713; Done" : "Mark"}
                  </button>
                </td>
              </tr>`;
            })
            .join("")}
        </tbody>
      </table>`;
  } else {
    container.removeAttribute("role");
    container.removeAttribute("tabindex");
    container.removeAttribute("aria-label");
    container.className = "stocks-grid";
    container.innerHTML = list
      .map((s) => {
        const effChg = isMomentum ? (s.effective_change_pct ?? s.change_pct) : s.change_pct;
        const isPos = effChg >= 0;
        const isDone = reviewedSet.has(s.ticker);
        const dotPct = srPositionPct(s);
        const s1Pct = srMarkerPct(s.levels.s1, s);
        const r1Pct = srMarkerPct(s.levels.r1, s);
        const emaAlignedCount = [s.emas.ema10, s.emas.ema21, s.emas.ema50, s.emas.ema200].filter((e) => s.price > e).length;

        if (isMomentum) {
          const sc = s.sector_comparison || {};
          const rs = sc.relative_strength_pct ?? 0;
          const rsPos = rs >= 0;
          const lp = s.level_profile || {};
          const gex = lp.gex_available;
          return `
          <article class="glass-panel stock-card ${isDone ? "reviewed" : ""}" data-ticker="${escapeHtml(s.ticker)}" tabindex="0">
            <div class="card-head">
              <div class="card-id">
                <div class="rank-badge">#${s.rank}</div>
                <div>
                  <div class="ticker-title">
                    <h2>${escapeHtml(s.ticker)}</h2>
                    <span class="cap-tag ${capClass(s.cap_tier)}">${escapeHtml(s.cap_tier || "")}</span>
                    <span class="catalyst-type-tag ${s.catalyst_bias === "Negative" ? "neg" : "pos"}">${escapeHtml(s.catalyst_type || "")}</span>
                  </div>
                  <p class="company-sub">${escapeHtml(s.name)} · ${fmtCap(s.market_cap_b)} · ${escapeHtml(s.sector)}</p>
                </div>
              </div>
              <div class="card-price-col">
                <div class="card-price">${fmtPrice(s.price)}</div>
                <span class="change-pill ${isPos ? "pos" : "neg"}">${isPos ? "+" : ""}${effChg.toFixed(2)}%</span>
              </div>
            </div>

            <div class="sector-rs-box">
              <span class="sector-rs-meta">vs ${escapeHtml(sc.etf || "Sector")} (${sc.sector_change_pct >= 0 ? "+" : ""}${(sc.sector_change_pct ?? 0).toFixed(2)}%)</span>
              <span class="rs-badge ${rsPos ? "pos" : "neg"}">RS ${rsPos ? "+" : ""}${rs.toFixed(2)}% · ${escapeHtml(sc.strength_label || "")}</span>
            </div>

            <p class="catalyst-card-line">${escapeHtml(s.catalyst.headline)}</p>

            <div class="sr-box">
              <div class="sr-header">
                <span>${gex ? "GEX & Options Walls" : "Previous Hold Levels"}</span>
                <span class="level-basis-chip ${gex ? "gex" : "hold"}">${gex ? "GEX Active" : "Prev Hold S/R"} · R/R ${s.levels.risk_reward}x</span>
              </div>
              <div class="sr-bar-track">
                <div class="sr-marker-s1" style="left:${s1Pct}%" title="S1 ${fmtPrice(s.levels.s1)}"></div>
                <div class="sr-marker-r1" style="left:${r1Pct}%" title="R1 ${fmtPrice(s.levels.r1)}"></div>
                <div class="sr-price-dot" style="left:${dotPct}%"></div>
              </div>
              <div class="sr-values">
                <span class="sr-s">S1: ${fmtPrice(s.levels.s1)} (-${s.levels.dist_s1_pct}%)</span>
                <span class="sr-r">R1: ${fmtPrice(s.levels.r1)} (+${s.levels.dist_r1_pct}%)</span>
              </div>
            </div>

            <div class="card-footer">
              <div class="mini-chips">
                <span class="mini-chip">RVOL ${s.rvol}x</span>
                <span class="mini-chip">RSI ${s.technicals.rsi14}</span>
                <span class="mini-chip">EMA ${emaAlignedCount}/4</span>
              </div>
              <div style="display:flex;gap:6px;align-items:center">
                <button type="button" class="mc-pin-btn ${window.GVMultiChart?.has(s.ticker) ? "pinned" : ""}" data-pin-chart="${escapeHtml(s.ticker)}">
                  ${window.GVMultiChart?.has(s.ticker) ? "&#x2713; In Wall" : "+ Chart"}
                </button>
                <button type="button" class="review-toggle-btn ${isDone ? "done" : ""}" data-review-ticker="${escapeHtml(s.ticker)}">
                  ${isDone ? "&#x2713; Reviewed" : "Mark Reviewed"}
                </button>
              </div>
            </div>
          </article>`;
        }

        return `
        <article class="glass-panel stock-card ${isDone ? "reviewed" : ""}" data-ticker="${escapeHtml(s.ticker)}" tabindex="0">
          <div class="card-head">
            <div class="card-id">
              <div class="rank-badge">#${s.rank}</div>
              <div>
                <div class="ticker-title">
                  <h2>${escapeHtml(s.ticker)}</h2>
                  <span class="sector-tag">${escapeHtml(s.sector)}</span>
                </div>
                <p class="company-sub">${escapeHtml(s.name)} · ${fmtCap(s.market_cap_b)}</p>
              </div>
            </div>
            <div class="card-price-col">
              <div class="card-price">${fmtPrice(s.price)}</div>
              <span class="change-pill ${isPos ? "pos" : "neg"}">${isPos ? "+" : ""}${s.change_pct.toFixed(2)}%</span>
            </div>
          </div>

          <div class="sr-box">
            <div class="sr-header">
              <span>Support / Resistance Ladder</span>
              <span class="sr-rr">R/R ${s.levels.risk_reward}x</span>
            </div>
            <div class="sr-bar-track">
              <div class="sr-marker-s1" style="left:${s1Pct}%" title="S1 ${fmtPrice(s.levels.s1)}"></div>
              <div class="sr-marker-r1" style="left:${r1Pct}%" title="R1 ${fmtPrice(s.levels.r1)}"></div>
              <div class="sr-price-dot" style="left:${dotPct}%"></div>
            </div>
            <div class="sr-values">
              <span class="sr-s">S1: ${fmtPrice(s.levels.s1)} (-${s.levels.dist_s1_pct}%)</span>
              <span class="sr-r">R1: ${fmtPrice(s.levels.r1)} (+${s.levels.dist_r1_pct}%)</span>
            </div>
          </div>

          <div class="card-pros-cons">
            <div class="pc-row">
              <span class="pc-icon pc-pro">+</span>
              <span class="pc-text">${escapeHtml(s.pros[0])}</span>
            </div>
            <div class="pc-row">
              <span class="pc-icon pc-con">&minus;</span>
              <span class="pc-text">${escapeHtml(s.cons[0])}</span>
            </div>
          </div>

          <div class="card-footer">
            <div class="mini-chips">
              <span class="mini-chip">Sent ${s.sentiment.score}</span>
              <span class="mini-chip">PCR ${s.oi.pcr}</span>
              <span class="mini-chip">EMA ${emaAlignedCount}/4</span>
            </div>
            <div style="display:flex;gap:6px;align-items:center">
              <button type="button" class="mc-pin-btn ${window.GVMultiChart?.has(s.ticker) ? "pinned" : ""}" data-pin-chart="${escapeHtml(s.ticker)}">
                ${window.GVMultiChart?.has(s.ticker) ? "&#x2713; In Wall" : "+ Chart"}
              </button>
              <button type="button" class="review-toggle-btn ${isDone ? "done" : ""}" data-review-ticker="${escapeHtml(s.ticker)}">
                ${isDone ? "&#x2713; Reviewed" : "Mark Reviewed"}
              </button>
            </div>
          </div>
        </article>`;
      })
      .join("");
  }

  // Bind click-to-open modal, pin-to-wall & review toggle
  container.querySelectorAll("[data-ticker]").forEach((el) => {
    el.addEventListener("click", (e) => {
      if (e.target.closest("[data-review-ticker]") || e.target.closest("[data-pin-chart]")) return;
      openModal(el.dataset.ticker);
    });
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openModal(el.dataset.ticker);
      }
    });
  });

  container.querySelectorAll("[data-pin-chart]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (window.GVMultiChart) {
        const added = window.GVMultiChart.toggle(btn.dataset.pinChart);
        window.GVMultiChart.syncPinButtons();
        if (!added && window.GVMultiChart.list().length >= window.GVMultiChart.MAX_CHARTS && !window.GVMultiChart.has(btn.dataset.pinChart)) {
          btn.textContent = "Max 6!";
          setTimeout(() => window.GVMultiChart.syncPinButtons(), 1400);
        }
      }
    });
  });

  container.querySelectorAll("[data-review-ticker]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleReview(btn.dataset.reviewTicker);
    });
  });
}

async function toggleReview(ticker) {
  const reviewed = new Set(state.journal.reviewed || []);
  if (reviewed.has(ticker)) {
    reviewed.delete(ticker);
  } else {
    reviewed.add(ticker);
  }
  state.journal = { ...state.journal, reviewed: Array.from(reviewed).sort() };
  saveLocalJournal(state.journal);
  renderSummary();
  renderStocks();
  if (state.selectedTicker === ticker) {
    updateModalReviewBtn(ticker);
  }

  try {
    const res = await fetch("/api/journal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "toggle_review", ticker }),
    });
    if (res.ok) {
      const data = await res.json();
      state.journal = data.journal;
      saveLocalJournal(state.journal);
    }
  } catch {
    // Local journal state already updated
  }
}

async function saveNote() {
  if (!state.selectedTicker) return;
  const note = document.getElementById("modalNoteInput").value;
  const statusEl = document.getElementById("noteSavedStatus");
  statusEl.textContent = "Saving...";
  const trimmed = note.trim();
  const nextNotes = { ...(state.journal.notes || {}) };
  if (trimmed) {
    nextNotes[state.selectedTicker] = trimmed;
  } else {
    delete nextNotes[state.selectedTicker];
  }
  state.journal = { ...state.journal, notes: nextNotes };
  saveLocalJournal(state.journal);

  try {
    const res = await fetch("/api/journal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "save_note", ticker: state.selectedTicker, note }),
    });
    statusEl.textContent = res.ok ? "Saved" : "Saved locally";
  } catch {
    statusEl.textContent = "Saved locally";
  }
}

function updateModalReviewBtn(ticker) {
  const btn = document.getElementById("modalReviewBtn");
  const isDone = (state.journal.reviewed || []).includes(ticker);
  btn.classList.toggle("done", isDone);
  btn.innerHTML = isDone ? "&#x2713; Reviewed" : "&#x2713; Mark Reviewed";
}

function openModal(ticker) {
  const stock = state.stocks.find((s) => s.ticker === ticker);
  if (!stock) return;
  state.selectedTicker = ticker;
  renderModal(stock);
  document.getElementById("detailModal").classList.remove("hidden");
  document.body.style.overflow = "hidden";
}

function closeModal() {
  state.selectedTicker = null;
  document.getElementById("detailModal").classList.add("hidden");
  document.body.style.overflow = "";
}

function stepModal(delta) {
  if (!state.selectedTicker) return;
  const list = getFilteredStocks();
  const idx = list.findIndex((s) => s.ticker === state.selectedTicker);
  if (idx === -1 || list.length === 0) return;
  const next = list[(idx + delta + list.length) % list.length];
  openModal(next.ticker);
}

function kvRow(label, valueHtml) {
  return `<div class="kv-row"><span class="kv-label">${label}</span><span class="kv-val">${valueHtml}</span></div>`;
}

function renderModal(s) {
  const isMomentum = state.mode === "momentum" && s.level_profile;
  document.getElementById("modalRank").textContent = `#${s.rank}`;
  document.getElementById("modalTitle").textContent = s.ticker;
  document.getElementById("modalSector").textContent = isMomentum ? `${s.catalyst_type} · ${s.sector}` : s.sector;
  document.getElementById("modalSignal").textContent = s.technicals.signal;
  document.getElementById("modalCompany").textContent = `${s.name} · Market Cap ${fmtCap(s.market_cap_b)} · Source: ${s.data_source}`;

  const capBadge = document.getElementById("modalCapTier");
  const rsBadge = document.getElementById("modalRsBadge");
  if (isMomentum) {
    capBadge.className = `cap-tag ${capClass(s.cap_tier)}`;
    capBadge.textContent = s.cap_tier;
    const sc = s.sector_comparison || {};
    const rs = sc.relative_strength_pct ?? 0;
    rsBadge.className = `rs-badge ${rs >= 0 ? "pos" : "neg"}`;
    rsBadge.textContent = `vs ${sc.etf} (${sc.sector_change_pct >= 0 ? "+" : ""}${(sc.sector_change_pct ?? 0).toFixed(2)}%) · RS ${rs >= 0 ? "+" : ""}${rs.toFixed(2)}%`;
  } else {
    capBadge.className = "cap-tag hidden";
    rsBadge.className = "rs-badge hidden";
  }

  document.getElementById("modalPrice").textContent = fmtPrice(s.price);
  const chgEl = document.getElementById("modalChange");
  const effChg = isMomentum ? (s.effective_change_pct ?? s.change_pct) : s.change_pct;
  const isPos = effChg >= 0;
  chgEl.textContent = `${isPos ? "+" : ""}${fmtPrice(s.change_abs).replace("$-", "-$")} (${isPos ? "+" : ""}${effChg.toFixed(2)}%)`;
  chgEl.style.color = isPos ? "var(--emerald)" : "var(--rose)";

  updateModalReviewBtn(s.ticker);

  // EMA 10, 21, 50, 200 card
  document.getElementById("modalEmaStackLabel").textContent = s.emas.stack_label;
  const fmtDist = (d) => `<span style="color:${d >= 0 ? "var(--emerald)" : "var(--rose)"}">${d >= 0 ? "+" : ""}${d}%</span>`;
  document.getElementById("modalEmaList").innerHTML = [
    kvRow("EMA 10 (Fast)", `${fmtPrice(s.emas.ema10)} (${fmtDist(s.emas.dist_ema10_pct)})`),
    kvRow("EMA 21 (Swing)", `${fmtPrice(s.emas.ema21)} (${fmtDist(s.emas.dist_ema21_pct)})`),
    kvRow("EMA 50 (Medium)", `${fmtPrice(s.emas.ema50)} (${fmtDist(s.emas.dist_ema50_pct)})`),
    kvRow("EMA 200 (Primary)", `${fmtPrice(s.emas.ema200)} (${fmtDist(s.emas.dist_ema200_pct)})`),
  ].join("");

  // Support & Resistance card
  document.getElementById("modalSrTitle").textContent =
    isMomentum && !s.level_profile.gex_available ? "Support & Resistance (Prev Hold)" : "Support & Resistance";
  document.getElementById("modalSrList").innerHTML = [
    kvRow("Resistance R2 (Major)", `<span class="sr-r">${fmtPrice(s.levels.r2)}</span>`),
    kvRow("Resistance R1 (Near)", `<span class="sr-r">${fmtPrice(s.levels.r1)} (+${s.levels.dist_r1_pct}%)</span>`),
    kvRow("Daily Pivot", `${fmtPrice(s.levels.pivot)}`),
    kvRow("Support S1 (Near)", `<span class="sr-s">${fmtPrice(s.levels.s1)} (-${s.levels.dist_s1_pct}%)</span>`),
    kvRow("Support S2 (Major)", `<span class="sr-s">${fmtPrice(s.levels.s2)}</span>`),
    kvRow("R/R to R1 vs S1", `${s.levels.risk_reward}x`),
  ].join("");

  // Sentiment & Sector Strength card
  document.getElementById("modalSentTitle").textContent = isMomentum ? "Sentiment & Sector Strength" : "Sentiment & Flow";
  document.getElementById("modalSentScore").textContent = `${s.sentiment.score} / 100`;
  document.getElementById("modalSentLabel").textContent = s.sentiment.label;
  document.getElementById("modalSentBar").style.width = `${s.sentiment.score}%`;
  const upside = s.sentiment.target_price ? (((s.sentiment.target_price - s.price) / s.price) * 100).toFixed(1) : "0.0";
  if (isMomentum) {
    const sc = s.sector_comparison || {};
    const rs = sc.relative_strength_pct ?? 0;
    document.getElementById("modalSentList").innerHTML = [
      kvRow(`Sector (${escapeHtml(sc.etf)})`, `${sc.sector_change_pct >= 0 ? "+" : ""}${(sc.sector_change_pct ?? 0).toFixed(2)}%`),
      kvRow("Rel Strength vs Sector", `<span class="${rs >= 0 ? "sr-s" : "sr-r"}">${rs >= 0 ? "+" : ""}${rs.toFixed(2)}% (${escapeHtml(sc.strength_label)})</span>`),
      kvRow("Analyst Buy / Hold / Sell", `${s.sentiment.analyst_buy} / ${s.sentiment.analyst_hold} / ${s.sentiment.analyst_sell}`),
      kvRow("Target Price", `${fmtPrice(s.sentiment.target_price)} (${upside >= 0 ? "+" : ""}${upside}%)`),
    ].join("");
  } else {
    document.getElementById("modalSentList").innerHTML = [
      kvRow("Analyst Buy / Hold / Sell", `${s.sentiment.analyst_buy} / ${s.sentiment.analyst_hold} / ${s.sentiment.analyst_sell}`),
      kvRow("Avg Target Price", `${fmtPrice(s.sentiment.target_price)} (${upside >= 0 ? "+" : ""}${upside}%)`),
      kvRow("Options Flow Bias", escapeHtml(s.sentiment.flow_bias)),
    ].join("");
  }

  // Open Interest / GEX or Previous Hold Levels card
  if (isMomentum && !s.level_profile.gex_available) {
    const hl = s.level_profile.hold_levels || {};
    document.getElementById("modalOiTitle").textContent = "Previous Hold Levels (No GEX)";
    document.getElementById("modalOiBar").innerHTML = `<div class="oi-call-fill" style="width:50%; background: linear-gradient(90deg, var(--emerald), var(--amber))"></div>`;
    document.getElementById("modalOiList").innerHTML = [
      kvRow("Level Basis", `<span class="level-basis-chip hold">Previous Hold S/R</span>`),
      kvRow("S1 Hold Shelf", `<span class="sr-s">${fmtPrice(hl.s1)}</span> (${hl.s1_touches || 1}x · ${escapeHtml(hl.s1_hold_date || "--")})`),
      kvRow("S2 Major Hold", `<span class="sr-s">${fmtPrice(hl.s2)}</span> (${hl.s2_touches || 1}x · ${escapeHtml(hl.s2_hold_date || "--")})`),
      kvRow("R1 Supply Hold", `<span class="sr-r">${fmtPrice(hl.r1)}</span> (${hl.r1_touches || 1}x · ${escapeHtml(hl.r1_hold_date || "--")})`),
      kvRow("R2 Major Ceiling", `<span class="sr-r">${fmtPrice(hl.r2)}</span> (${hl.r2_touches || 1}x · ${escapeHtml(hl.r2_hold_date || "--")})`),
    ].join("");
  } else if (isMomentum && s.level_profile.gex_available) {
    const lp = s.level_profile;
    const callShare = s.oi.total_oi ? Math.round((s.oi.call_oi / s.oi.total_oi) * 100) : 50;
    document.getElementById("modalOiTitle").textContent = "GEX & Options Walls";
    document.getElementById("modalOiBar").innerHTML = `<div class="oi-call-fill" style="width:${callShare}%"></div>`;
    document.getElementById("modalOiList").innerHTML = [
      kvRow("GEX Regime", `<span class="level-basis-chip gex">${escapeHtml(lp.net_gex_bias)}</span>`),
      kvRow("Gamma Flip / Max Pain", `${fmtPrice(lp.gamma_flip)}`),
      kvRow("Call Wall / Put Wall", `${fmtPrice(lp.call_wall)} / ${fmtPrice(lp.put_wall)}`),
      kvRow("Put/Call OI Ratio (PCR)", `${s.oi.pcr} (${fmtCompactOI(s.oi.total_oi)})`),
      kvRow("Implied Vol (IV)", `${s.oi.iv_pct}%`),
    ].join("");
  } else {
    document.getElementById("modalOiTitle").textContent = "Open Interest (OI) & Options";
    const callShare = s.oi.total_oi ? Math.round((s.oi.call_oi / s.oi.total_oi) * 100) : 50;
    document.getElementById("modalOiBar").innerHTML = `<div class="oi-call-fill" style="width:${callShare}%"></div>`;
    document.getElementById("modalOiList").innerHTML = [
      kvRow("Call OI / Put OI", `<span class="sr-s">${fmtCompactOI(s.oi.call_oi)}</span> / <span class="sr-r">${fmtCompactOI(s.oi.put_oi)}</span>`),
      kvRow("Put/Call OI Ratio (PCR)", `${s.oi.pcr}`),
      kvRow("Max Pain Strike", `${fmtPrice(s.oi.max_pain)}`),
      kvRow("Call Wall / Put Wall", `${fmtPrice(s.oi.call_wall)} / ${fmtPrice(s.oi.put_wall)}`),
      kvRow("Implied Vol (IV) / OI &Delta;", `${s.oi.iv_pct}% / +${s.oi.oi_change_pct}%`),
    ].join("");
  }

  // Catalyst card
  document.getElementById("modalEventCountdown").textContent = `T-${s.catalyst.days_to_event}d`;
  document.getElementById("modalCatalystHeadline").textContent = s.catalyst.headline;
  document.getElementById("modalNextEvent").textContent = `Next Catalyst: ${s.catalyst.next_event}`;
  document.getElementById("modalCatalystDrivers").innerHTML = s.catalyst.drivers
    .map((d) => `<li>${escapeHtml(d)}</li>`)
    .join("");

  // Extra Technical & Fundamental stats
  document.getElementById("modalExtraStats").innerHTML = [
    { k: "RSI (14)", v: s.technicals.rsi14 },
    { k: "ATR (14)", v: fmtPrice(s.technicals.atr14) },
    { k: "Rel Volume", v: `${s.rvol}x` },
    { k: "Fwd P/E", v: `${s.pe_fwd}x` },
    { k: "Rev Growth", v: `+${s.rev_growth_pct}%` },
    { k: "Beta / MACD", v: `${s.beta} · ${s.technicals.macd_bias.split(" ")[0]}` },
  ]
    .map((m) => `<div class="mini-stat-box"><span>${m.k}</span><strong>${m.v}</strong></div>`)
    .join("");

  document.getElementById("modal52Low").textContent = `52W Low: ${fmtPrice(s.week52_low)}`;
  document.getElementById("modal52Pos").textContent = `52W Range: ${s.week52_pos_pct}%`;
  document.getElementById("modal52High").textContent = `52W High: ${fmtPrice(s.week52_high)}`;
  document.getElementById("modal52Fill").style.width = `${s.week52_pos_pct}%`;
  document.getElementById("modal52Dot").style.left = `${s.week52_pos_pct}%`;

  // Pros, Cons & Note
  document.getElementById("modalProsList").innerHTML = s.pros.map((p) => `<li>${escapeHtml(p)}</li>`).join("");
  document.getElementById("modalConsList").innerHTML = s.cons.map((c) => `<li>${escapeHtml(c)}</li>`).join("");
  document.getElementById("modalNoteInput").value = (state.journal.notes || {})[s.ticker] || "";
  document.getElementById("noteSavedStatus").textContent = (state.journal.notes || {})[s.ticker]
    ? "Loaded saved note"
    : "No note yet today";

  drawEmaChart(s, null);
}

function drawEmaChart(stock, hoverIdx) {
  const canvas = document.getElementById("emaChartCanvas");
  const wrap = canvas.parentElement;
  const dpr = window.devicePixelRatio || 1;
  const width = wrap.clientWidth || 860;
  const height = 290;
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);

  const ch = stock.chart;
  const n = ch.closes.length;
  const pad = { top: 18, right: 64, bottom: 26, left: 14 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const allVals = [...ch.closes];
  if (state.emaVisibility.ema10) allVals.push(...ch.ema10);
  if (state.emaVisibility.ema21) allVals.push(...ch.ema21);
  if (state.emaVisibility.ema50) allVals.push(...ch.ema50);
  if (state.emaVisibility.ema200) allVals.push(...ch.ema200);
  if (state.emaVisibility.levels) {
    allVals.push(stock.levels.s1, stock.levels.r1);
  }

  const minV = Math.min(...allVals) * 0.985;
  const maxV = Math.max(...allVals) * 1.015;
  const xFor = (i) => pad.left + (i / Math.max(1, n - 1)) * plotW;
  const yFor = (v) => pad.top + ((maxV - v) / Math.max(0.01, maxV - minV)) * plotH;

  ctx.clearRect(0, 0, width, height);

  // Grid lines & right Y-axis price labels
  ctx.strokeStyle = "rgba(255,255,255,0.07)";
  ctx.lineWidth = 1;
  ctx.fillStyle = "rgba(148,163,184,0.8)";
  ctx.font = "11px -apple-system, BlinkMacSystemFont, sans-serif";
  for (let g = 0; g <= 4; g++) {
    const y = pad.top + (g / 4) * plotH;
    const val = maxV - (g / 4) * (maxV - minV);
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(width - pad.right, y);
    ctx.stroke();
    ctx.fillText(fmtPrice(val), width - pad.right + 6, y + 4);
  }

  // S1 / R1 dashed horizontal lines
  if (state.emaVisibility.levels) {
    const drawLevel = (val, color, label) => {
      const y = yFor(val);
      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(width - pad.right, y);
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.fillText(`${label} ${fmtPrice(val)}`, pad.left + 6, y - 4);
      ctx.restore();
    };
    drawLevel(stock.levels.r1, "rgba(251,113,133,0.75)", "R1");
    drawLevel(stock.levels.s1, "rgba(52,211,153,0.75)", "S1");
  }

  // Area fill under price
  const grad = ctx.createLinearGradient(0, pad.top, 0, pad.top + plotH);
  grad.addColorStop(0, "rgba(255,255,255,0.16)");
  grad.addColorStop(1, "rgba(255,255,255,0.0)");
  ctx.beginPath();
  ch.closes.forEach((c, i) => {
    const x = xFor(i);
    const y = yFor(c);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.lineTo(xFor(n - 1), pad.top + plotH);
  ctx.lineTo(xFor(0), pad.top + plotH);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  const drawLine = (series, color, lineWidth = 1.6) => {
    ctx.beginPath();
    series.forEach((v, i) => {
      const x = xFor(i);
      const y = yFor(v);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  };

  if (state.emaVisibility.ema200) drawLine(ch.ema200, "#fb7185", 1.5);
  if (state.emaVisibility.ema50) drawLine(ch.ema50, "#a78bfa", 1.5);
  if (state.emaVisibility.ema21) drawLine(ch.ema21, "#fbbf24", 1.5);
  if (state.emaVisibility.ema10) drawLine(ch.ema10, "#38bdf8", 1.5);
  drawLine(ch.closes, "#f8fafc", 2.1);

  // X-axis date ticks
  ctx.fillStyle = "rgba(148,163,184,0.75)";
  [0, Math.floor(n / 2), n - 1].forEach((idx) => {
    const x = xFor(idx);
    const label = ch.dates[idx];
    const alignOffset = idx === n - 1 ? -58 : idx === 0 ? 0 : -28;
    ctx.fillText(label, x + alignOffset, height - 6);
  });

  // Hover crosshair
  if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < n) {
    const hx = xFor(hoverIdx);
    const hy = yFor(ch.closes[hoverIdx]);
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = "rgba(15,23,42,0.28)";
    ctx.beginPath();
    ctx.moveTo(hx, pad.top);
    ctx.lineTo(hx, pad.top + plotH);
    ctx.stroke();
    ctx.restore();

    ctx.beginPath();
    ctx.arc(hx, hy, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.strokeStyle = "#0f766e";
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  const readoutEl = document.getElementById("chartHoverReadout");
  if (readoutEl) {
    if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < n) {
      readoutEl.textContent =
        `${ch.dates[hoverIdx]} · Close ${fmtPrice(ch.closes[hoverIdx])} · ` +
        `EMA10 ${fmtPrice(ch.ema10[hoverIdx])} · EMA21 ${fmtPrice(ch.ema21[hoverIdx])} · ` +
        `EMA50 ${fmtPrice(ch.ema50[hoverIdx])} · EMA200 ${fmtPrice(ch.ema200[hoverIdx])}`;
    } else {
      readoutEl.textContent =
        "Hover chart to inspect daily close & EMA 10 / 21 / 50 / 200 levels";
    }
  }
}

function wireEvents() {
  const modeTabs = Array.from(document.querySelectorAll(".mode-tab[data-mode]"));
  modeTabs.forEach((tab, idx) => {
    tab.addEventListener("click", () => {
      if (state.viewMode === "multichart") {
        state.viewMode = "grid";
        window.history.replaceState(null, "", tab.dataset.mode === "momentum" ? "#momentum" : "#top20");
      }
      if (tab.dataset.mode === state.mode) {
        syncModeChrome();
        renderStocks();
      } else {
        switchMode(tab.dataset.mode);
      }
    });
    tab.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        const nextIdx = (idx + (e.key === "ArrowRight" ? 1 : -1) + modeTabs.length) % modeTabs.length;
        modeTabs[nextIdx].focus();
        switchMode(modeTabs[nextIdx].dataset.mode);
      }
    });
  });

  const mcTab = document.getElementById("tabMultiChart");
  if (mcTab) {
    mcTab.addEventListener("click", () => {
      state.viewMode = "multichart";
      window.history.replaceState(null, "", "#multichart");
      renderStocks();
    });
  }

  document.getElementById("capFilterSelect").addEventListener("change", (e) => {
    state.capFilter = e.target.value;
    renderStocks();
  });

  document.getElementById("searchInput").addEventListener("input", (e) => {
    state.search = e.target.value;
    renderStocks();
  });

  document.getElementById("quickFilterSelect").addEventListener("change", (e) => {
    state.quickFilter = e.target.value;
    renderStocks();
  });

  document.getElementById("sortSelect").addEventListener("change", (e) => {
    state.sortBy = e.target.value;
    renderStocks();
  });

  document.querySelectorAll(".view-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".view-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.viewMode = btn.dataset.view;
      if (state.viewMode === "multichart") {
        window.history.replaceState(null, "", "#multichart");
      } else if (window.location.hash === "#multichart") {
        window.history.replaceState(null, "", state.mode === "momentum" ? "#momentum" : "#top20");
      }
      renderStocks();
    });
  });

  document.getElementById("refreshBtn").addEventListener("click", () => {
    const live = document.getElementById("liveFetchToggle").checked;
    refreshStocks(live, false);
  });

  document.getElementById("liveFetchToggle").addEventListener("change", (e) => {
    if (e.target.checked) refreshStocks(true, true);
  });

  setInterval(() => {
    if (document.getElementById("liveFetchToggle").checked) {
      refreshStocks(true, true);
    }
  }, 60_000);

  document.getElementById("closeModalBtn").addEventListener("click", closeModal);
  document.getElementById("detailModal").addEventListener("click", (e) => {
    if (e.target.id === "detailModal") closeModal();
  });
  document.getElementById("prevStockBtn").addEventListener("click", () => stepModal(-1));
  document.getElementById("nextStockBtn").addEventListener("click", () => stepModal(1));
  document.getElementById("modalReviewBtn").addEventListener("click", () => {
    if (state.selectedTicker) toggleReview(state.selectedTicker);
  });
  document.getElementById("saveNoteBtn").addEventListener("click", saveNote);

  document.querySelectorAll("#emaToggles input").forEach((chk) => {
    chk.addEventListener("change", () => {
      state.emaVisibility[chk.dataset.ema] = chk.checked;
      const stock = state.stocks.find((s) => s.ticker === state.selectedTicker);
      if (stock) drawEmaChart(stock, null);
    });
  });

  const canvas = document.getElementById("emaChartCanvas");
  canvas.addEventListener("mousemove", (e) => {
    const stock = state.stocks.find((s) => s.ticker === state.selectedTicker);
    if (!stock) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const padLeft = 14;
    const padRight = 64;
    const plotW = Math.max(1, rect.width - padLeft - padRight);
    const ratio = Math.max(0, Math.min(1, (x - padLeft) / plotW));
    const idx = Math.round(ratio * (stock.chart.closes.length - 1));
    drawEmaChart(stock, idx);
  });

  canvas.addEventListener("mouseleave", () => {
    const stock = state.stocks.find((s) => s.ticker === state.selectedTicker);
    if (stock) drawEmaChart(stock, null);
  });

  window.addEventListener("resize", () => {
    const stock = state.stocks.find((s) => s.ticker === state.selectedTicker);
    if (stock) drawEmaChart(stock, null);
  });

  window.addEventListener("keydown", (e) => {
    if (!state.selectedTicker) return;
    if (e.key === "Escape") closeModal();
    if (e.key === "ArrowLeft") stepModal(-1);
    if (e.key === "ArrowRight") stepModal(1);
  });
}

syncModeChrome();
wireEvents();
fetchActiveMode().catch((err) => {
  document.getElementById("stocksContainer").innerHTML =
    `<div class="glass-panel empty-state">Error loading dashboard data: ${escapeHtml(err.message)}</div>`;
});
