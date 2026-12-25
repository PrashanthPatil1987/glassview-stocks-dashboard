"""GET /api/health serverless handler."""

from __future__ import annotations

from api._common import JsonBaseHandler


class handler(JsonBaseHandler):
    """Health check endpoint."""

    def do_GET(self) -> None:  # noqa: N802
        self._send_json({"ok": True, "service": "glassview-stocks-dashboard"})
