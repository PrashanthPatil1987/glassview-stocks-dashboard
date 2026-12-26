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

// Prices, plans and sign-up links are marked data-commercial and stay hidden until the admin switches them on.
if (document.querySelector("[data-commercial]") && location.pathname.replace(/\.html$/, "") !== "/admin") {
  GV.session().then((s) => {
    document.documentElement.classList.toggle("gv-commercial", s.commercial === true);
    if (s.commercial && location.hash === "#pricing") document.getElementById("pricing")?.scrollIntoView();
  }).catch(() => {});
}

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
  add("meta", { name: "theme-color", content: "#f5f2ea" });
  add("meta", { name: "apple-mobile-web-app-capable", content: "yes" });
  add("meta", { name: "apple-mobile-web-app-title", content: "Glassview" });
  if ("serviceWorker" in navigator) {
    addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
  }
})();

// One app: the dashboard links to the tile menu on the Desk.
(() => {
  const run = () => {
    const path = location.pathname.replace(/\.html$/, "");
    if (path !== "/dashboard") return;
    const head = document.querySelector(".topbar-head");
    if (!head || document.getElementById("gvMenu")) return;
    const el = document.createElement("a");
    el.id = "gvMenu";
    el.className = "btn-glass-secondary";
    el.href = "/desk#/home";
    el.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/></svg>Menu';
    head.insertBefore(el, head.firstChild);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run); else run();
})();
