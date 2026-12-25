"""/api/stripe-webhook — Stripe payment handling in one function.

GET  ?session_id=...  Stripe redirects here after checkout; activates the account.
POST                  Webhook that keeps subscriber status in sync (renewals, cancellations).

Set STRIPE_WEBHOOK_SECRET and point a Stripe webhook at this URL with events:
customer.subscription.updated, customer.subscription.deleted
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import sys
import time
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import parse_qs, urlparse

ROOT = str(Path(__file__).resolve().parent.parent)
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

import lib_auth as A  # noqa: E402

STATUS_MAP = {"active": "active", "trialing": "active", "past_due": "pending", "unpaid": "pending",
              "canceled": "canceled", "incomplete_expired": "canceled"}


def verify(payload: bytes, header: str, secret: str) -> bool:
    parts = dict(p.split("=", 1) for p in header.split(",") if "=" in p)
    ts, sig = parts.get("t", ""), parts.get("v1", "")
    if not ts or not sig or abs(time.time() - int(ts)) > 600:
        return False
    expected = hmac.new(secret.encode(), f"{ts}.".encode() + payload, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, sig)


class handler(BaseHTTPRequestHandler):
    def _done(self, code: int) -> None:
        self.send_response(code)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def _redirect(self, location: str, cookie: str | None = None) -> None:
        self.send_response(303)
        self.send_header("Location", location)
        self.send_header("Cache-Control", "no-store")
        if cookie:
            self.send_header("Set-Cookie", cookie)
        self.end_headers()

    def do_GET(self) -> None:  # noqa: N802
        sid = (parse_qs(urlparse(self.path).query).get("session_id") or [""])[0]
        if not sid.startswith("cs_"):
            return self._redirect("/pending?error=checkout")
        try:
            sess = A.stripe("GET", f"checkout/sessions/{sid}")
            email = (sess.get("client_reference_id") or sess.get("customer_email") or "").lower()
            user = A.get_user(email)
            paid = sess.get("status") == "complete" and sess.get("payment_status") in ("paid", "no_payment_required")
            if not user or not paid:
                return self._redirect("/pending?error=payment")
            user.update(
                status="active",
                source="stripe",
                stripe_customer=sess.get("customer"),
                stripe_subscription=sess.get("subscription"),
                plan=(sess.get("metadata") or {}).get("plan", user.get("plan")),
            )
            A.save_user(user)
            if sess.get("subscription"):
                A.kv("SET", f"sub:{sess['subscription']}", email)
            cookie = A.session_cookie(A.make_token(A.user_claims(user)))
            return self._redirect("/dashboard?welcome=1", cookie)
        except RuntimeError:
            return self._redirect("/pending?error=server")

    def do_POST(self) -> None:  # noqa: N802
        secret = os.environ.get("STRIPE_WEBHOOK_SECRET", "")
        payload = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        if not secret or not verify(payload, self.headers.get("Stripe-Signature", ""), secret):
            return self._done(400)
        event = json.loads(payload)
        obj = (event.get("data") or {}).get("object") or {}
        if event.get("type", "").startswith("customer.subscription."):
            email = (obj.get("metadata") or {}).get("email") or A.kv("GET", f"sub:{obj.get('id')}")
            user = A.get_user(email) if email else None
            if user:
                user["status"] = STATUS_MAP.get(obj.get("status"), user.get("status"))
                user["stripe_subscription"] = obj.get("id")
                A.save_user(user)
        return self._done(200)
