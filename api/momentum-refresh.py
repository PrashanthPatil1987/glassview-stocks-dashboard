"""POST /api/momentum-refresh serverless handler."""

from __future__ import annotations

from api._common import JsonBaseHandler
from glassview_service import handle_momentum_refresh


class handler(JsonBaseHandler):
    """Run momentum catalyst + sector-strength analysis and return refreshed payload."""

    def do_POST(self) -> None:  # noqa: N802
        body = self._read_json_body()
        self._send_json(handle_momentum_refresh(body))
