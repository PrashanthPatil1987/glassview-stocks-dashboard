"""/api/auth — sign up, log in, log out, current session.

POST {action: "signup", email, password, plan, promo}
POST {action: "login", email, password}
POST {action: "checkout"}          (resume checkout for a pending subscriber)
POST {action: "logout"}
GET                                  -> current session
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


def stripe_enabled() -> bool:
    return bool(os.environ.get("STRIPE_SECRET_KEY"))


class handler(BaseHTTPRequestHandler):
    def _send(self, payload: dict, status: int = HTTPStatus.OK, cookie: str | None = None) -> None:
        raw = json.dumps(payload).encode()
        self.send_response(int(status))
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        if cookie:
            self.send_header("Set-Cookie", cookie)
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _claims(self) -> dict | None:
        return A.read_token(A.cookie_from_header(self.headers.get("Cookie")))

    def do_GET(self) -> None:  # noqa: N802
        claims = self._claims()
        cookie = None
        if claims and claims.get("role") == "subscriber":
            # Re-read the account so an admin activation or a payment takes effect without re-login.
            try:
                user = A.get_user(claims["sub"])
                if user:
                    claims = A.user_claims(user)
                    cookie = A.session_cookie(A.make_token(claims))
                else:
                    claims, cookie = None, A.clear_cookie()
            except RuntimeError:
                pass  # database unreachable: keep the current session
        commercial = A.commercial_on()
        self._send({"session": claims, "commercial": commercial, "stripe_enabled": commercial and stripe_enabled(),
                    "plans": A.PLANS if commercial else {}}, cookie=cookie)

    def do_POST(self) -> None:  # noqa: N802
        try:
            length = int(self.headers.get("Content-Length") or 0)
            body = json.loads(self.rfile.read(length) or b"{}") if length else {}
        except (ValueError, json.JSONDecodeError):
            body = {}
        action = body.get("action")
        try:
            if action in ("signup", "checkout") and not A.commercial_on():
                return self._send({"error": "Sign-up is closed right now."}, HTTPStatus.FORBIDDEN)
            if action == "signup":
                return self._signup(body)
            if action == "login":
                return self._login(body)
            if action == "checkout":
                return self._resume_checkout()
            if action == "logout":
                return self._send({"ok": True}, cookie=A.clear_cookie())
            return self._send({"error": "Unknown action"}, HTTPStatus.BAD_REQUEST)
        except ValueError as exc:
            return self._send({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
        except RuntimeError as exc:
            return self._send({"error": str(exc)}, HTTPStatus.SERVICE_UNAVAILABLE)

    # ---- actions ----
    def _signup(self, body: dict) -> None:
        email = str(body.get("email", "")).strip().lower()
        password = str(body.get("password", ""))
        name = str(body.get("name", "")).strip()[:80]
        plan = body.get("plan") if body.get("plan") in A.PLANS else "monthly"
        promo = str(body.get("promo", "")).strip().upper()[:40] or None
        if not A.EMAIL_RE.match(email):
            raise ValueError("Enter a valid email address")
        if len(password) < 8:
            raise ValueError("Password must be at least 8 characters")
        if not body.get("accept_terms"):
            raise ValueError("Please accept the risk disclaimer to continue")
        if A.get_user(email):
            raise ValueError("An account with this email already exists. Log in instead.")

        user = {
            "email": email,
            "name": name,
            "password": A.hash_password(password),
            "plan": plan,
            "promo": promo,
            "status": "pending",
            "source": "signup",
            "created_at": int(time.time()),
        }
        A.save_user(user)
        cookie = A.session_cookie(A.make_token(A.user_claims(user)))

        if stripe_enabled():
            url = A.create_checkout(email, plan, A.base_url(self.headers), promo)
            return self._send({"ok": True, "next": url}, cookie=cookie)
        return self._send({"ok": True, "next": "/pending"}, cookie=cookie)

    def _login(self, body: dict) -> None:
        ident = str(body.get("email", "")).strip()
        password = str(body.get("password", ""))
        if A.check_admin(ident, password):
            token = A.make_token({"sub": ident, "role": "admin", "status": "active"})
            return self._send({"ok": True, "next": "/admin"}, cookie=A.session_cookie(token))
        user = A.get_user(ident.lower())
        if not user or not A.check_password(password, user.get("password", "")):
            time.sleep(0.4)
            raise ValueError("Email or password is incorrect")
        cookie = A.session_cookie(A.make_token(A.user_claims(user)))
        nxt = "/dashboard" if user.get("status") == "active" else "/pending"
        return self._send({"ok": True, "next": nxt}, cookie=cookie)

    def _resume_checkout(self) -> None:
        claims = self._claims()
        if not claims or claims.get("role") != "subscriber":
            raise ValueError("Log in first")
        user = A.get_user(claims["sub"])
        if not user:
            raise ValueError("Account not found")
        if not stripe_enabled():
            raise ValueError("Online payment isn't switched on yet. Your account will be activated by the Glassview team.")
        url = A.create_checkout(user["email"], user.get("plan", "monthly"), A.base_url(self.headers), user.get("promo"))
        return self._send({"ok": True, "next": url})
