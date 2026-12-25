// Shared helpers for Glassview account pages.
window.GV = {
  async post(url, body) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(body),
    });
    let data = {};
    try { data = await res.json(); } catch (_) { /* empty */ }
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  },
  async session() {
    const res = await fetch("/api/auth", { credentials: "same-origin" });
    return res.json();
  },
  bindForm(form, handler) {
    const btn = form.querySelector("button[type=submit]");
    const msg = form.querySelector(".msg");
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      msg.className = "msg";
      msg.textContent = "";
      btn.disabled = true;
      try {
        await handler(new FormData(form), msg);
      } catch (err) {
        msg.className = "msg err";
        msg.textContent = err.message;
      } finally {
        btn.disabled = false;
      }
    });
  },
  async logout() {
    await GV.post("/api/auth", { action: "logout" }).catch(() => {});
    location.href = "/";
  },
};

// Make every page installable as an app (manifest, icons, offline worker).
(() => {
  const head = document.head;
  const add = (tag, attrs) => {
    if (attrs.rel && head.querySelector(`${tag}[rel="${attrs.rel}"]`)) return;
    if (attrs.name && head.querySelector(`meta[name="${attrs.name}"]`)) return;
    const el = document.createElement(tag);
    Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
    head.appendChild(el);
  };
  add("link", { rel: "manifest", href: "/manifest.webmanifest", crossorigin: "use-credentials" });
  add("link", { rel: "icon", type: "image/png", href: "/icons/favicon.png" });
  add("link", { rel: "apple-touch-icon", href: "/icons/apple-touch-icon.png" });
  add("meta", { name: "theme-color", content: "#e3ece9" });
  add("meta", { name: "apple-mobile-web-app-capable", content: "yes" });
  add("meta", { name: "apple-mobile-web-app-title", content: "Glassview" });
  if ("serviceWorker" in navigator) {
    addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
  }
})();

// One app: link the dashboard and the trading desk to each other.
(() => {
  const run = () => {
    const path = location.pathname.replace(/\.html$/, "");
    if (path === "/desk") {
      const nav = document.getElementById("nav");
      if (!nav || document.getElementById("gvApps")) return;
      const el = document.createElement("nav");
      el.id = "gvApps";
      el.innerHTML = '<div class="group">Glassview</div><a href="/dashboard"><span class="ic">◧</span>Glassview 20 &amp; Momentum</a>';
      nav.parentNode.insertBefore(el, nav);
      return;
    }
    if (path !== "/dashboard") return;
    const shell = document.querySelector(".app-shell");
    if (!shell || document.getElementById("gvApps")) return;
    const links = [["overview", "Market overview"], ["charts", "Charts"], ["analyze", "Analyze"], ["daytrade", "Day-trade plan"],
      ["snapshot", "GEX scanner"], ["buyzone", "Buy zone"], ["sellzone", "Sell zone"], ["longpicks", "Long picks"],
      ["news", "News"], ["catalysts", "Catalysts"], ["leaders", "Leaderboard"], ["learn", "Learning board"]];
    const st = document.createElement("style");
    st.textContent = "#gvApps{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:10px 14px;margin:0 0 14px;border-radius:14px;" +
      "background:rgba(255,255,255,.55);border:1px solid rgba(255,255,255,.9);backdrop-filter:blur(12px);font-size:13px}" +
      "#gvApps b{margin-right:6px;opacity:.75;font-weight:600}#gvApps a{color:inherit;text-decoration:none;padding:5px 12px;border-radius:999px;" +
      "border:1px solid rgba(14,28,25,.12);background:rgba(255,255,255,.6);font-weight:600}#gvApps a:hover{border-color:#0d9488}" +
      "#gvApps a.on{background:#0d9488;color:#fff;border-color:transparent}";
    document.head.appendChild(st);
    const el = document.createElement("nav");
    el.id = "gvApps";
    el.setAttribute("aria-label", "Glassview sections");
    el.innerHTML = '<a class="on" href="/dashboard">Glassview 20 &amp; Momentum</a><b>Trading desk:</b>' +
      links.map(([id, label]) => `<a href="/desk#/${id}">${label}</a>`).join("");
    shell.insertBefore(el, shell.firstChild);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run); else run();
})();
