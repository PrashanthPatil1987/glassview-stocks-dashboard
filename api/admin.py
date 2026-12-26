"""/api/admin — admin-only subscriber management.

GET                                         -> list subscribers + stats
POST {action:"add", email, name, plan, password, promo}   -> add an active subscriber
POST {action:"set_status", email, status}   -> active | pending | canceled
POST {action:"delete", email}
POST {action:"set_commercial", on}         -> show or hide pricing, plans, sign-up and checkout
POST {action:"set_gex_key", key} / {action:"clear_gex_key"}   -> GEX data key, stored server-side only
"""

from __future__ import annotations

import json
import os
import sys
import time
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler
from pathlib import Path

ROOT = str(Path(__file__).resolve().parent.parent)
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

import lib_auth as A  # noqa: E402

STATUSES = ("active", "pending", "canceled")


def gex_status() -> dict:
    """Whether a GEX data key is set, and its last 4 characters. The key itself never leaves the server."""
    saved = None
    try:
        saved = A.kv("GET", A.GEX_KEY_NAME)
    except RuntimeError:
        pass
    env = os.environ.get("GEX_DATA_KEY") or os.environ.get("TANUKI_API_KEY")
    key = saved or env
    return {"set": bool(key), "last4": key[-4:] if key and len(key) >= 8 else None,
            "source": "admin" if saved else "env" if env else None}


class handler(BaseHTTPRequestHandler):
    def _send(self, payload: dict, status: int = HTTPStatus.OK) -> None:
        raw = json.dumps(payload).encode()
        self.send_response(int(status))
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _is_admin(self) -> bool:
        claims = A.read_token(A.cookie_from_header(self.headers.get("Cookie")))
        return bool(claims and claims.get("role") == "admin")

    def do_GET(self) -> None:  # noqa: N802
        if not self._is_admin():
            return self._send({"error": "Admin only"}, HTTPStatus.FORBIDDEN)
        try:
            users = A.list_users()
        except RuntimeError as exc:
            return self._send({"error": str(exc), "users": [], "gex": gex_status()}, HTTPStatus.SERVICE_UNAVAILABLE)
        stats = {s: sum(1 for u in users if u.get("status") == s) for s in STATUSES}
        mrr = sum(
            (A.PLANS[u["plan"]]["amount"] / 100) / (12 if u["plan"] == "yearly" else 1)
            for u in users
            if u.get("status") == "active" and u.get("plan") in A.PLANS
        )
        self._send(
            {
                "gex": gex_status(),
                "commercial": A.commercial_on(),
                "users": users,
                "stats": dict(stats, total=len(users), mrr=round(mrr, 2)),
                "stripe_enabled": bool(os.environ.get("STRIPE_SECRET_KEY")),
            }
        )

    def do_POST(self) -> None:  # noqa: N802
        if not self._is_admin():
            return self._send({"error": "Admin only"}, HTTPStatus.FORBIDDEN)
        try:
            length = int(self.headers.get("Content-Length") or 0)
            body = json.loads(self.rfile.read(length) or b"{}") if length else {}
        except (ValueError, json.JSONDecodeError):
            body = {}
        email = str(body.get("email", "")).strip().lower()
        action = body.get("action")
        try:
            if action == "set_commercial":
                on = body.get("on") is True
                A.kv("SET", A.COMMERCIAL_NAME, "1" if on else "0")
                return self._send({"ok": True, "commercial": on})
            if action == "set_gex_key":
                key = str(body.get("key", "")).strip()
                if len(key) < 8 or len(key) > 400 or any(c.isspace() for c in key):
                    raise ValueError("That doesn't look like a valid key")
                A.kv("SET", A.GEX_KEY_NAME, key)
                return self._send({"ok": True, "gex": gex_status()})
            if action == "clear_gex_key":
                A.kv("DEL", A.GEX_KEY_NAME)
                return self._send({"ok": True, "gex": gex_status()})
            if action == "add":
                if not A.EMAIL_RE.match(email):
                    raise ValueError("Enter a valid email address")
                if A.get_user(email):
                    raise ValueError("That subscriber already exists")
                password = str(body.get("password", ""))
                if len(password) < 8:
                    raise ValueError("Temporary password must be at least 8 characters")
                plan = body.get("plan") if body.get("plan") in A.PLANS else "monthly"
                A.save_user(
                    {
                        "email": email,
                        "name": str(body.get("name", "")).strip()[:80],
                        "password": A.hash_password(password),
                        "plan": plan,
                        "promo": (str(body.get("promo", "")).strip().upper()[:40] or None),
                        "status": "active",
                        "source": "admin",
                        "created_at": int(time.time()),
                    }
                )
                return self._send({"ok": True})
            user = A.get_user(email)
            if not user:
                raise ValueError("Subscriber not found")
            if action == "set_status":
                status = body.get("status")
                if status not in STATUSES:
                    raise ValueError("Unknown status")
                user["status"] = status
                A.save_user(user)
                return self._send({"ok": True})
            if action == "delete":
                A.kv("DEL", f"user:{email}")
                A.kv("SREM", "users", email)
                return self._send({"ok": True})
            raise ValueError("Unknown action")
        except ValueError as exc:
            return self._send({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
        except RuntimeError as exc:
            return self._send({"error": str(exc)}, HTTPStatus.SERVICE_UNAVAILABLE)
