#!/usr/bin/env python3
"""
Glassview Top 20 Stocks Dashboard — Local Web & API Server.

Serves the Glassview static frontend from ./public and exposes JSON endpoints:
  - GET  /api/health         Health check
  - GET  /api/stocks         Top 20 analyzed stocks + daily review journal
  - POST /api/daily-refresh  Re-run daily analyzer (attempts live fetch if requested)
  - POST /api/journal        Persist daily review checkmarks and per-stock notes
"""

from __future__ import annotations

import json
import mimetypes
import os
import sys
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from glassview_service import (
    get_momentum_response,
    get_stocks_response,
    handle_daily_refresh,
    handle_journal_action,
    handle_momentum_refresh,
    load_stocks_data,
)

BASE_DIR = Path(__file__).resolve().parent
PUBLIC_DIR = BASE_DIR / "public"


class GlassviewHandler(BaseHTTPRequestHandler):
    """HTTP request handler for Glassview Dashboard."""

    server_version = "GlassviewStocks/1.0"

    def log_message(self, format: str, *args) -> None:  # noqa: A003
        sys.stderr.write(f"[glassview] {self.address_string()} - {format % args}\n")

    def _send_json(self, payload: dict, status: int = HTTPStatus.OK) -> None:
        raw = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def _read_json_body(self) -> dict:
        length = int(self.headers.get("Content-Length", "0") or "0")
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        try:
            return json.loads(raw.decode("utf-8"))
        except json.JSONDecodeError:
            return {}

    def do_GET(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/api/health":
            self._send_json({"ok": True, "service": "glassview-stocks-dashboard"})
            return

        if path == "/api/stocks":
            qs = parse_qs(parsed.query)
            force_live = qs.get("live", ["0"])[0] == "1"
            self._send_json(get_stocks_response(force_live=force_live))
            return

        if path == "/api/momentum":
            qs = parse_qs(parsed.query)
            force_live = qs.get("live", ["0"])[0] == "1"
            self._send_json(get_momentum_response(force_live=force_live))
            return

        # Static file serving from ./public (supports Vercel cleanUrls)
        rel = "index.html" if path in ("", "/") else path.lstrip("/")
        public_root = PUBLIC_DIR.resolve()
        target = (public_root / rel).resolve()
        if (not target.is_file()) and not Path(rel).suffix:
            candidate = (public_root / f"{rel}.html").resolve()
            if str(candidate).startswith(str(public_root)) and candidate.is_file():
                target = candidate
        if not str(target).startswith(str(public_root)) or not target.is_file():
            self.send_error(HTTPStatus.NOT_FOUND, "Not Found")
            return

        ctype, _ = mimetypes.guess_type(str(target))
        data = target.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", f"{ctype or 'application/octet-stream'}; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        path = parsed.path
        body = self._read_json_body()

        if path == "/api/daily-refresh":
            self._send_json(handle_daily_refresh(body))
            return

        if path == "/api/momentum-refresh":
            self._send_json(handle_momentum_refresh(body))
            return

        if path == "/api/journal":
            status, payload = handle_journal_action(body)
            self._send_json(payload, status=status)
            return

        self.send_error(HTTPStatus.NOT_FOUND, "Endpoint not found")


def main() -> None:
    port = int(os.environ.get("PORT", "8765"))
    host = os.environ.get("HOST", "127.0.0.1")
    PUBLIC_DIR.mkdir(parents=True, exist_ok=True)
    # Refresh live prices on startup (gracefully falls back to baseline if offline)
    load_stocks_data(force_live=True)
    server = ThreadingHTTPServer((host, port), GlassviewHandler)
    print(f"Glassview Top 20 Stocks Dashboard running at http://{host}:{port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down server.")
        server.server_close()


if __name__ == "__main__":
    main()
