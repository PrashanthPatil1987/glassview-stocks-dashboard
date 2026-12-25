"""GET /api/intraday — live OHLCV bars (incl. pre/post market) for the live chart.

Query params:
  symbol   ticker, e.g. AAPL
  tf       one of 1m, 5m, 15m, 1h, 1d (default 5m)
  mode     "full" (history for indicators) or "tail" (latest bars only, for polling)
"""

from __future__ import annotations

import json
import re
import ssl
import time
import urllib.error
import urllib.request
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler
from urllib.parse import parse_qs, quote, urlparse

# timeframe -> (yahoo interval, full range, tail range)
TIMEFRAMES = {
    "1m": ("1m", "5d", "1d"),
    "5m": ("5m", "1mo", "1d"),
    "15m": ("15m", "1mo", "5d"),
    "1h": ("60m", "6mo", "5d"),
    "1d": ("1d", "2y", "5d"),
}
SYMBOL_RE = re.compile(r"^[A-Z0-9.\-^=]{1,15}$")
YAHOO_HOSTS = ("query1.finance.yahoo.com", "query2.finance.yahoo.com")
HEADERS = {"User-Agent": "Mozilla/5.0"}  # Yahoo 429s most fuller UA strings


def fetch_bars(symbol: str, tf: str, mode: str) -> dict:
    interval, full_range, tail_range = TIMEFRAMES[tf]
    rng = tail_range if mode == "tail" else full_range
    prepost = "false" if tf == "1d" else "true"
    path = (
        f"/v8/finance/chart/{quote(symbol)}?interval={interval}&range={rng}"
        f"&includePrePost={prepost}&events=div%2Csplits"
    )
    ctx = ssl.create_default_context()
    last_err: Exception | None = None
    for host in YAHOO_HOSTS:
        try:
            req = urllib.request.Request(f"https://{host}{path}", headers=HEADERS)
            with urllib.request.urlopen(req, timeout=8, context=ctx) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
            break
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
            last_err = exc
    else:
        raise RuntimeError(f"Yahoo request failed: {last_err}")

    result = (payload.get("chart") or {}).get("result") or []
    if not result:
        raise RuntimeError("No chart data for symbol")
    res = result[0]
    meta = res.get("meta", {})
    ts = res.get("timestamp") or []
    q = ((res.get("indicators") or {}).get("quote") or [{}])[0]
    bars = []
    for i, t in enumerate(ts):
        o, h, l, c = (q.get(k, [None] * len(ts))[i] for k in ("open", "high", "low", "close"))
        if None in (o, h, l, c):
            continue
        v = (q.get("volume") or [0] * len(ts))[i] or 0
        bars.append([t, round(o, 4), round(h, 4), round(l, 4), round(c, 4), int(v)])

    period = meta.get("currentTradingPeriod") or {}
    regular = period.get("regular") or {}
    now = time.time()
    state = "CLOSED"
    for name, key in (("PRE", "pre"), ("REGULAR", "regular"), ("POST", "post")):
        win = period.get(key) or {}
        if win.get("start", 0) <= now < win.get("end", 0):
            state = name
    return {
        "symbol": symbol,
        "tf": tf,
        "mode": mode,
        "gmtoffset": regular.get("gmtoffset", meta.get("gmtoffset", -18000)),
        "price": meta.get("regularMarketPrice"),
        "prev_close": meta.get("chartPreviousClose") or meta.get("previousClose"),
        "market_state": state,
        "fetched_at": int(time.time()),
        "bars": bars,  # [unix_ts, open, high, low, close, volume]
    }


class handler(BaseHTTPRequestHandler):
    """Return intraday/daily bars for one symbol."""

    def _send(self, payload: dict, status: int = HTTPStatus.OK, cache: str = "no-store") -> None:
        raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        self.send_response(int(status))
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", cache)
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self) -> None:  # noqa: N802
        qs = parse_qs(urlparse(self.path).query)
        symbol = (qs.get("symbol", [""])[0] or "").upper().strip()
        tf = (qs.get("tf", ["5m"])[0] or "5m").lower()
        mode = "tail" if qs.get("mode", ["full"])[0] == "tail" else "full"
        if not SYMBOL_RE.match(symbol) or tf not in TIMEFRAMES:
            self._send({"error": "invalid symbol or timeframe"}, HTTPStatus.BAD_REQUEST)
            return
        try:
            data = fetch_bars(symbol, tf, mode)
        except Exception as exc:  # noqa: BLE001
            self._send({"error": str(exc)}, HTTPStatus.BAD_GATEWAY)
            return
        # Short shared CDN cache so many viewers of one symbol share one Yahoo call.
        ttl = 5 if mode == "tail" else 30
        self._send(data, cache=f"public, max-age=0, s-maxage={ttl}, stale-while-revalidate={ttl}")
