"""GET /api/stocks serverless handler."""

from __future__ import annotations

from urllib.parse import parse_qs, urlparse

from api._common import JsonBaseHandler
from glassview_service import get_stocks_response


class handler(JsonBaseHandler):
    """Return analyzed Top 20 stocks and daily journal."""

    def do_GET(self) -> None:  # noqa: N802
        qs = parse_qs(urlparse(self.path).query)
        force_live = qs.get("live", ["0"])[0] == "1"
        self._send_json(get_stocks_response(force_live=force_live))
