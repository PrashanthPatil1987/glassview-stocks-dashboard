"""POST /api/daily-refresh serverless handler."""

from __future__ import annotations

from api._common import JsonBaseHandler
from glassview_service import handle_daily_refresh


class handler(JsonBaseHandler):
    """Run daily stock analysis and return refreshed payload."""

    def do_POST(self) -> None:  # noqa: N802
        body = self._read_json_body()
        self._send_json(handle_daily_refresh(body))
