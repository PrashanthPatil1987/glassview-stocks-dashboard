"""Accounts, sessions, Upstash storage and Stripe helpers for Glassview subscriptions.

Environment variables:
  SESSION_SECRET        random string used to sign login cookies (required)
  ADMIN_USERNAME        admin login name (default "admin")
  ADMIN_PASSWORD        admin password; admin login is disabled when unset
  STRIPE_SECRET_KEY     sk_test_... or sk_live_...
  STRIPE_WEBHOOK_SECRET whsec_... (optional, for renewals/cancellations)
  KV_REST_API_URL / KV_REST_API_TOKEN  (or UPSTASH_REDIS_REST_URL / _TOKEN), set by the Upstash integration
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

COOKIE = "gv_session"
GEX_KEY_NAME = "settings:gex_key"
COMMERCIAL_NAME = "settings:commercial"
SESSION_TTL = 7 * 24 * 3600
EMAIL_RE = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,190}\.[A-Za-z]{2,}$")

PLANS = {
    "monthly": {"name": "Glassview Pro · Monthly", "amount": 2900, "interval": "month", "label": "$29 / month"},
    "yearly": {"name": "Glassview Pro · Yearly", "amount": 30000, "interval": "year", "label": "$300 / year"},
}


# ---------------- signing ----------------
def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _secret() -> bytes:
    secret = os.environ.get("SESSION_SECRET", "")
    if len(secret) < 16:
        raise RuntimeError("SESSION_SECRET is not configured")
    return secret.encode()


def make_token(claims: dict[str, Any]) -> str:
    body = dict(claims, exp=int(time.time()) + SESSION_TTL)
    payload = _b64(json.dumps(body, separators=(",", ":")).encode())
    sig = _b64(hmac.new(_secret(), payload.encode(), hashlib.sha256).digest())
    return f"{payload}.{sig}"


def read_token(token: str | None) -> dict[str, Any] | None:
    if not token or "." not in token:
        return None
    payload, sig = token.rsplit(".", 1)
    good = _b64(hmac.new(_secret(), payload.encode(), hashlib.sha256).digest())
    if not hmac.compare_digest(good, sig):
        return None
    try:
        claims = json.loads(_unb64(payload))
    except (ValueError, json.JSONDecodeError):
        return None
    if claims.get("exp", 0) < time.time():
        return None
    return claims


def session_cookie(token: str) -> str:
    return f"{COOKIE}={token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age={SESSION_TTL}"


def clear_cookie() -> str:
    return f"{COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0"


def cookie_from_header(header: str | None) -> str | None:
    for part in (header or "").split(";"):
        name, _, value = part.strip().partition("=")
        if name == COOKIE:
            return value
    return None


# ---------------- passwords ----------------
def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 200_000)
    return f"pbkdf2${_b64(salt)}${_b64(digest)}"


def check_password(password: str, stored: str) -> bool:
    try:
        _, salt, digest = stored.split("$")
    except ValueError:
        return False
    test = hashlib.pbkdf2_hmac("sha256", password.encode(), _unb64(salt), 200_000)
    return hmac.compare_digest(_b64(test), digest)


def check_admin(username: str, password: str) -> bool:
    admin_pw = os.environ.get("ADMIN_PASSWORD", "")
    admin_user = os.environ.get("ADMIN_USERNAME", "admin")
    if not admin_pw:
        return False
    return hmac.compare_digest(username.encode(), admin_user.encode()) and hmac.compare_digest(
        password.encode(), admin_pw.encode()
    )


# ---------------- storage (Upstash Redis REST) ----------------
def _kv_conf() -> tuple[str, str]:
    url = os.environ.get("KV_REST_API_URL") or os.environ.get("UPSTASH_REDIS_REST_URL")
    token = os.environ.get("KV_REST_API_TOKEN") or os.environ.get("UPSTASH_REDIS_REST_TOKEN")
    if not url or not token:
        raise RuntimeError("Database is not connected yet (add Upstash for Redis in Vercel Storage)")
    return url.rstrip("/"), token


def kv(*command: str) -> Any:
    url, token = _kv_conf()
    req = urllib.request.Request(
        url,
        data=json.dumps(list(command)).encode(),
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=8) as resp:
        out = json.loads(resp.read().decode())
    if "error" in out:
        raise RuntimeError(out["error"])
    return out.get("result")


def get_user(email: str) -> dict[str, Any] | None:
    raw = kv("GET", f"user:{email}")
    return json.loads(raw) if raw else None


def save_user(user: dict[str, Any]) -> None:
    user["updated_at"] = int(time.time())
    kv("SET", f"user:{user['email']}", json.dumps(user))
    kv("SADD", "users", user["email"])


def list_users() -> list[dict[str, Any]]:
    emails = kv("SMEMBERS", "users") or []
    users = []
    for email in emails:
        u = get_user(email)
        if u:
            u.pop("password", None)
            users.append(u)
    users.sort(key=lambda u: u.get("created_at", 0), reverse=True)
    return users


def user_claims(user: dict[str, Any]) -> dict[str, Any]:
    return {"sub": user["email"], "role": "subscriber", "status": user.get("status", "pending"), "plan": user.get("plan")}


# ---------------- commercial switch (Admin > Pricing and sign-up) ----------------
def commercial_on() -> bool:
    """Whether pricing, plans, sign-up and checkout are offered. Off unless the admin has switched it on."""
    try:
        return kv("GET", COMMERCIAL_NAME) == "1"
    except (RuntimeError, OSError):
        return False


# ---------------- Stripe (REST, no SDK) ----------------
def stripe(method: str, path: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
    key = os.environ.get("STRIPE_SECRET_KEY", "")
    if not key.startswith(("sk_test_", "sk_live_", "rk_test_", "rk_live_")):
        raise RuntimeError("Stripe is not connected yet (add STRIPE_SECRET_KEY in Vercel)")
    url = f"https://api.stripe.com/v1/{path}"
    data = None
    if params and method == "GET":
        url += "?" + urllib.parse.urlencode(params)
    elif params:
        data = urllib.parse.urlencode(params).encode()
    req = urllib.request.Request(
        url,
        data=data,
        method=method,
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/x-www-form-urlencoded"},
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            return json.loads(resp.read().decode())
    except urllib.error.HTTPError as exc:
        try:
            msg = json.loads(exc.read().decode()).get("error", {}).get("message", str(exc))
        except Exception:  # noqa: BLE001
            msg = str(exc)
        raise RuntimeError(msg) from exc


def find_promotion(code: str) -> str | None:
    res = stripe("GET", "promotion_codes", {"code": code, "active": "true", "limit": 1})
    data = res.get("data") or []
    return data[0]["id"] if data else None


def create_checkout(email: str, plan_key: str, base_url: str, promo: str | None) -> str:
    plan = PLANS[plan_key]
    params: dict[str, Any] = {
        "mode": "subscription",
        "customer_email": email,
        "client_reference_id": email,
        "line_items[0][quantity]": 1,
        "line_items[0][price_data][currency]": "usd",
        "line_items[0][price_data][unit_amount]": plan["amount"],
        "line_items[0][price_data][recurring][interval]": plan["interval"],
        "line_items[0][price_data][product_data][name]": plan["name"],
        "metadata[plan]": plan_key,
        "subscription_data[metadata][email]": email,
        "subscription_data[metadata][plan]": plan_key,
        "success_url": f"{base_url}/api/stripe-webhook?session_id={{CHECKOUT_SESSION_ID}}",
        "cancel_url": f"{base_url}/signup?canceled=1&plan={plan_key}",
    }
    if promo:
        promo_id = find_promotion(promo)
        if not promo_id:
            raise ValueError("That promo code isn't valid or has expired")
        params["discounts[0][promotion_code]"] = promo_id
    else:
        params["allow_promotion_codes"] = "true"
    return stripe("POST", "checkout/sessions", params)["url"]


def base_url(headers: Any) -> str:
    host = headers.get("x-forwarded-host") or headers.get("host") or ""
    proto = headers.get("x-forwarded-proto") or "https"
    return f"{proto}://{host}"
