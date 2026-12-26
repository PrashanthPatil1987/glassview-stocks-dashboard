"""GET /api/intraday — live OHLCV bars (incl. pre/post market) for the live chart.

Query params:
  symbol   ticker, e.g. AAPL
  tf       one of 1m, 5m, 10m, 15m, 1h, 1d (default 5m); 10m is built from 5m bars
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
    "10m": ("5m", "1mo", "1d"),  # Yahoo has no 10m interval: fetched as 5m, merged below
    "15m": ("15m", "1mo", "5d"),
    "1h": ("60m", "6mo", "5d"),
    "1d": ("1d", "2y", "5d"),
}
SYMBOL_RE = re.compile(r"^[A-Z0-9.\-^=]{1,15}$")
YAHOO_HOSTS = ("query1.finance.yahoo.com", "query2.finance.yahoo.com")
HEADERS = {"User-Agent": "Mozilla/5.0"}  # Yahoo 429s most fuller UA strings


def aggregate(bars: list, seconds: int) -> list:
    """Merge bars into fixed buckets (aligned to the epoch, so 9:30 ET starts a bucket)."""
    out: list = []
    for t, o, h, l, c, v in bars:
        b = t - (t % seconds)
        if out and out[-1][0] == b:
            cur = out[-1]
            cur[2] = max(cur[2], h)
            cur[3] = min(cur[3], l)
            cur[4] = c
            cur[5] += v
        else:
            out.append([b, o, h, l, c, v])
    return out


def drop_spikes(bars: list) -> list:
    """Drop one-bar bad prints: a bar far (>2.5%) from its neighbours while they agree with each other."""
    out: list = []
    for i, bar in enumerate(bars):
        if out and i + 1 < len(bars):
            ref = out[-1][4]
            nxt = bars[i + 1][4]
            far = max(abs(bar[k] - ref) for k in (1, 4)) / ref > 0.025
            if far and abs(nxt - ref) / ref < 0.01:
                continue
        out.append(bar)
    return out


def clean_ext_prints(bars: list) -> list:
    """Extended-hours bars from Yahoo carry no volume and often contain stray prints far from the market.
    Pull any price that sits more than 1.2% from the local median (prior 4 closes + next 2) back to it."""
    out: list = []
    n = len(bars)
    for i, bar in enumerate(bars):
        if bar[5]:
            out.append(bar)
            continue
        near = [x[4] for x in out[-4:]] + [bars[j][4] for j in range(i + 1, min(n, i + 3))]
        if len(near) < 3:
            out.append(bar)
            continue
        near.sort()
        med = near[len(near) // 2]
        lo, hi = med * 0.988, med * 1.012
        o, h, l, c = (min(max(v, lo), hi) for v in bar[1:5])
        out.append([bar[0], o, max(h, o, c), min(l, o, c), c, bar[5]])
    return out


def session_prev_close(bars: list, gmtoffset: int, tf: str):
    """Close of the previous trading day's regular session, from the bars themselves."""
    if len(bars) < 2:
        return None
    if tf == "1d":
        return bars[-2][4]
    day = lambda t: (t + gmtoffset) // 86400
    mins = lambda t: ((t + gmtoffset) % 86400) // 60
    last_day = day(bars[-1][0])
    for t, _o, _h, _l, c, _v in reversed(bars):
        if day(t) < last_day and 570 <= mins(t) < 960:  # 9:30 to 16:00 exchange time
            return c
    return None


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

    if tf != "1d":
        bars = drop_spikes(bars)
        bars = clean_ext_prints(bars)
        # Yahoo sends bad prints (wicks several % away from the body), mostly around the open and close
        # and in extended hours. Cap each wick at a few typical bar ranges beyond its body.
        ranges = sorted(b[2] - b[3] for b in bars if b[2] > b[3])
        typical = ranges[len(ranges) // 2] if ranges else 0
        for b in bars:
            top, bot = max(b[1], b[4]), min(b[1], b[4])
            cap = max(typical * (4 if b[5] else 2.5), top * 0.0008)
            if b[2] > top + cap:
                b[2] = round(top + cap, 4)
            if b[3] < bot - cap:
                b[3] = round(bot - cap, 4)
    if tf == "10m":
        bars = aggregate(bars, 600)

    period = meta.get("currentTradingPeriod") or {}
    regular = period.get("regular") or {}
    gmtoffset = regular.get("gmtoffset", meta.get("gmtoffset", -18000))
    prev_close = None
    if mode == "tail" and tf != "1d":
        prev_close = meta.get("chartPreviousClose") or meta.get("previousClose")
    if prev_close is None:
        prev_close = session_prev_close(bars, gmtoffset, tf)
    if prev_close is None:
        prev_close = meta.get("previousClose") or meta.get("chartPreviousClose")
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
        "gmtoffset": gmtoffset,
        "price": meta.get("regularMarketPrice"),
        "prev_close": prev_close,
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
