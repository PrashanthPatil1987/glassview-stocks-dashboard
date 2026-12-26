// Routing Middleware: only signed-in, active subscribers (or the admin) reach the dashboard and its data.
export const config = {
  runtime: "nodejs",
  matcher: [
    "/dashboard",
    "/dashboard.html",
    "/admin",
    "/admin.html",
    "/api/stocks",
    "/api/momentum",
    "/api/daily-refresh",
    "/api/momentum-refresh",
    "/api/journal",
    "/api/intraday",
    "/desk",
    "/desk.html",
    "/api/desk",
  ],
};

const COOKIE = "gv_session";
const enc = new TextEncoder();

function b64urlToBytes(s) {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const bin = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function readSession(request) {
  const secret = process.env.SESSION_SECRET || "";
  if (secret.length < 16) return null;
  const header = request.headers.get("cookie") || "";
  const match = header.split(";").map((p) => p.trim()).find((p) => p.startsWith(COOKIE + "="));
  if (!match) return null;
  const token = match.slice(COOKIE.length + 1);
  const dot = token.lastIndexOf(".");
  if (dot < 1) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  try {
    const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    const ok = await crypto.subtle.verify("HMAC", key, b64urlToBytes(sig), enc.encode(payload));
    if (!ok) return null;
    const claims = JSON.parse(new TextDecoder().decode(b64urlToBytes(payload)));
    if (!claims.exp || claims.exp * 1000 < Date.now()) return null;
    return claims;
  } catch {
    return null;
  }
}

// Re-check the account in the database so a cancellation or a failed payment ends access at once,
// not when the 7-day login cookie runs out. Results are cached per instance for 60 seconds.
const statusCache = new Map();
async function liveStatus(email, fallback) {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token || !email) return fallback;
  const hit = statusCache.get(email);
  if (hit && hit.until > Date.now()) return hit.status;
  try {
    const res = await fetch(url.replace(/\/$/, ""), {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(["GET", `user:${email}`]),
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return fallback;
    const out = await res.json();
    const status = out.result ? JSON.parse(out.result).status || "pending" : "deleted";
    statusCache.set(email, { status, until: Date.now() + 60_000 });
    if (statusCache.size > 5000) statusCache.clear();
    return status;
  } catch {
    return fallback; // database hiccup: fall back to the signed cookie rather than locking everyone out
  }
}

function deny(request, isApi, to) {
  if (isApi) {
    return new Response(JSON.stringify({ error: "Please log in with an active subscription" }), {
      status: 401,
      headers: { "content-type": "application/json", "cache-control": "no-store" },
    });
  }
  const url = new URL(to, request.url);
  return new Response(null, { status: 302, headers: { Location: url.toString(), "cache-control": "no-store" } });
}

export default async function middleware(request) {
  const { pathname } = new URL(request.url);
  const isApi = pathname.startsWith("/api/");
  // The weekday 8 AM sector refresh calls /api/desk with the schedule secret; api/desk.py checks it again.
  const cron = process.env.CRON_SECRET || "";
  if (pathname === "/api/desk" && cron.length >= 16 && request.headers.get("authorization") === `Bearer ${cron}`) return undefined;
  const claims = await readSession(request);
  if (!claims) return deny(request, isApi, "/login?next=" + encodeURIComponent(pathname));

  const isAdmin = claims.role === "admin";
  if (pathname.startsWith("/admin")) {
    return isAdmin ? undefined : deny(request, isApi, "/login?admin=1");
  }
  if (isAdmin) return undefined;
  const status = await liveStatus(claims.sub, claims.status);
  if (status === "active") return undefined; // continue to the page / API
  if (status === "deleted") return deny(request, isApi, "/login?next=" + encodeURIComponent(pathname));
  return deny(request, isApi, "/pending");
}
