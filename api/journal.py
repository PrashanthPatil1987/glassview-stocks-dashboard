"""POST /api/journal serverless handler."""

from __future__ import annotations

from api._common import JsonBaseHandler
from glassview_service import handle_journal_action


class handler(JsonBaseHandler):
    """Persist daily review checkmarks and analyst notes."""

    def do_POST(self) -> None:  # noqa: N802
        body = self._read_json_body()
        status, payload = handle_journal_action(body)
        self._send_json(payload, status=status)
