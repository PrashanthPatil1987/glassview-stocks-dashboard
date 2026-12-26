"""/api/desk?cmd=<name>&ticker=...&tickers=... — Glassview Desk (market, ticker, scanner and intel pages).

Members only (middleware.js checks the session). The GEX data key comes from the admin page setting
(stored server-side in Upstash) or the GEX_API_KEY env var. It is never sent to the browser.
"""

from __future__ import annotations

import json
import re
import os
import sys
import time
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import parse_qs, urlparse

ROOT = Path(__file__).resolve().parent.parent
BUNDLE_PARTS = [ROOT / "desk" / f"desk_bundle.part{i}" for i in range(5)]   # Desk code + assets (tar.xz, split)
DESK = Path("/tmp/gvdesk")


def _unpack() -> Path:
    import io
    import tarfile
    mark = DESK / ".ok"
    if not mark.exists():
        DESK.mkdir(parents=True, exist_ok=True)
        raw = b"".join(p.read_bytes() for p in BUNDLE_PARTS)
        with tarfile.open(fileobj=io.BytesIO(raw), mode="r:xz") as tf:
            tf.extractall(DESK, filter="data")
        mark.write_text("ok")
    return DESK


_unpack()
for p in (str(ROOT), str(DESK / "chartwiz")):
    if p not in sys.path:
        sys.path.insert(0, p)
os.environ.setdefault("MPLCONFIGDIR", "/tmp/mpl")
os.environ.setdefault("LEARN_OUT", "/tmp/gvlearn")
ASSETS = {"desk.js": "text/javascript; charset=utf-8", "desk.css": "text/css; charset=utf-8"}
LEARN = {"orb": "orb", "vwap": "vwap", "clouds": "ripster", "emas": "emas", "zanger": "zanger",
         "trendlines": "trendlines", "gex": "gex", "orb_vwap": "orb_vwap", "gex_clouds": "gex_ripster"}

import lib_auth as A  # noqa: E402
import desk_cmds as D  # noqa: E402


# ---- Sectors: pre-market prices before the open, and a stored morning snapshot (cron) ----
from zoneinfo import ZoneInfo  # noqa: E402

from bot import sector as _sector  # noqa: E402

try:
    _ET = ZoneInfo("America/New_York")
except Exception:  # noqa: BLE001  no tz database
    import datetime as _dt0
    _ET = _dt0.timezone(_dt0.timedelta(hours=-5))
_orig_perf = _sector.perf
SECTOR_SNAP = "desk:sector:morning"


def _premarket() -> bool:
    import datetime as _dt
    et = _dt.datetime.now(_ET)
    m = et.hour * 60 + et.minute
    return et.weekday() < 5 and 240 <= m < 570


def _perf_premarket(sym):
    """Same as the Desk's perf(), but before the open the 1-day move uses the latest pre-market price."""
    base = _orig_perf(sym)
    if not base or not _premarket():
        return base
    try:
        r = _sector.requests.get(f"https://query1.finance.yahoo.com/v8/finance/chart/{sym}",
                                 params={"interval": "5m", "range": "1d", "includePrePost": "true"},
                                 headers=_sector.UA, timeout=10)
        res = r.json()["chart"]["result"][0]
        meta = res["meta"]
        reg_t, reg_px = meta.get("regularMarketTime", 0), meta.get("regularMarketPrice")
        pts = [(t, c) for t, c in zip(res.get("timestamp") or [], res["indicators"]["quote"][0]["close"])
               if c is not None and t > reg_t]
        if not pts or not reg_px:
            return base
        px = pts[-1][1]
        d1 = (px / reg_px - 1) * 100
        d7 = ((px / reg_px) * (1 + base[1] / 100) - 1) * 100
        return d1, d7
    except Exception:  # noqa: BLE001
        return base


_sector.perf = _perf_premarket


def _sector_run() -> dict:
    out = D.cmd_sector({})
    if _premarket():
        import datetime as _dt
        stamp = _dt.datetime.now(_ET).strftime("%-I:%M %p ET")
        for f in out.get("embed", {}).get("fields", []):
            if f.get("name") == "Rotation":
                f["value"] = f"Pre-market prices as of {stamp} (1-day = move vs yesterday's close).\n" + f["value"]
    return out


D.COMMANDS["sector"] = (lambda a: _sector_run(), False)

import leaders as _leaders  # noqa: E402

D.COMMANDS["leaders"] = (lambda a: _leaders.compute(A.kv), False)
D.TTL["leaders"] = 600

import sweeps as _sweeps  # noqa: E402

_sweeps.install()

import catalysts as _catalysts  # noqa: E402

D.COMMANDS["catalyst-cards"] = (lambda a: _catalysts.compute((a.get("ticker") or "").upper() or None), False)
D.TTL["catalyst-cards"] = 600


def _snap_get():
    try:
        raw = A.kv("GET", SECTOR_SNAP)
        return json.loads(raw) if raw else None
    except Exception:  # noqa: BLE001
        return None

_key_cache = {"at": 0.0, "val": None}
NEEDS_GEX = {"gex", "buy-zone", "sell-zone", "move"}


def gex_key() -> str | None:
    """Admin-saved key first (cached 60s per instance), then the env var."""
    now = time.time()
    if now - _key_cache["at"] > 60:
        val = None
        try:
            val = A.kv("GET", A.GEX_KEY_NAME)
        except Exception:  # noqa: BLE001  database not connected yet
            val = None
        _key_cache.update(at=now, val=val)
    return _key_cache["val"] or os.environ.get("GEX_DATA_KEY") or os.environ.get("TANUKI_API_KEY")


class handler(BaseHTTPRequestHandler):
    def _send(self, payload: dict, status: int = 200) -> None:
        raw = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _raw(self, body: bytes, ctype: str, cache: str) -> None:
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", cache)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _learn(self, name: str) -> None:
        fn_name = LEARN.get(name)
        if not fn_name:
            return self._send({"error": "Unknown lesson"}, 404)
        out = Path(os.environ["LEARN_OUT"]) / f"{fn_name}.png"
        if not out.exists() or time.time() - out.stat().st_mtime > 86400:
            from bot import learn
            learn.ALL[fn_name]()
        return self._raw(out.read_bytes(), "image/png", "private, max-age=86400")

    def do_GET(self) -> None:  # noqa: N802
        q = {k: v[0] for k, v in parse_qs(urlparse(self.path).query).items()}
        if q.get("asset") in ASSETS:
            body = (DESK / q["asset"]).read_bytes()
            return self._raw(body, ASSETS[q["asset"]], "private, max-age=300")
        name = q.get("cmd", "")
        if name in ("", "sector") and self.headers.get("Authorization", "").startswith("Bearer "):
            # Weekday 8 AM ET schedule (vercel.json "schedules"): store a pre-market sector snapshot.
            import hmac
            secret = os.environ.get("CRON_SECRET", "")
            if len(secret) < 16 or not hmac.compare_digest(self.headers.get("Authorization", ""), f"Bearer {secret}"):
                return self._send({"error": "Not allowed"}, 401)
            out = _sector_run()
            now = time.time()
            try:
                A.kv("SET", SECTOR_SNAP, json.dumps({"at": now, "out": out}), "EX", "86400")
            except Exception as e:  # noqa: BLE001
                return self._send({"ok": False, "error": f"Couldn't save the snapshot: {e}"[:200]}, 502)
            with D._lock:
                D._cache[("sector", None, None, None, None, None, None)] = (now, out)
            try:  # also roll the Leaderboard forward (adds new leaders, removes 50 EMA failures)
                lb = _leaders.compute(A.kv)
                with D._lock:
                    D._cache[("leaders", None, None, None, None, None, None)] = (time.time(), lb)
            except Exception:  # noqa: BLE001
                pass
            return self._send({"ok": True, "at": now, "sectors": len(out.get("data", {}).get("sectors", []))})
        if name == "learn-img":
            try:
                return self._learn(q.get("name", ""))
            except Exception as e:  # noqa: BLE001
                return self._send({"error": f"Couldn't draw this example: {e}"[:200]}, 502)
        if name not in D.COMMANDS:
            return self._send({"error": f"Unknown command {name}"[:80]}, 404)
        fn, needs_ticker = D.COMMANDS[name]
        try:
            a = {}
            if needs_ticker or q.get("ticker"):
                a["ticker"] = D.check_ticker(q.get("ticker"))
            for k in ("tickers",):
                if q.get(k):
                    a[k] = q[k][:400]
            if q.get("move"):
                a["move"] = q["move"][:5]
            for k in ("entry", "stop", "target", "rr", "price", "grade", "status"):
                if q.get(k):
                    a[k] = q[k][:60]
        except ValueError as e:
            return self._send({"error": str(e)}, 400)

        key = gex_key()
        if key:
            os.environ["GEX_API_KEY"] = key
        else:
            os.environ.pop("GEX_API_KEY", None)
            if name in NEEDS_GEX:
                return self._send({"error": "GEX Levels aren't switched on yet. The admin adds the GEX data key "
                                            "on the admin page.", "gex_missing": True}, 503)

        ck = (name, a.get("ticker"), a.get("tickers"), a.get("move"), a.get("entry"), a.get("stop"), a.get("target"))
        fresh = q.get("fresh") == "1"
        with D._lock:
            hit = D._cache.get(ck)
        if fresh:
            import main
            from bot import move as mv
            syms = [a["ticker"]] if a.get("ticker") else D._symbols(a.get("tickers"), []) if a.get("tickers") else None
            main.tanuki_invalidate(syms)
            mv.invalidate(syms)
        if hit and not fresh and time.time() - hit[0] < D.TTL.get(name, 60):
            return self._send(dict(hit[1], cached=True, asof=hit[0]))
        if name == "sector" and not fresh and not hit:
            snap = _snap_get()
            if snap and time.time() - snap.get("at", 0) < 3600:
                with D._lock:
                    D._cache[ck] = (snap["at"], snap["out"])
                return self._send(dict(snap["out"], cached=True, asof=snap["at"]))
        try:
            out = fn(a)
        except KeyError as e:
            if e.args and e.args[0] == "GEX_API_KEY":
                return self._send({"error": "GEX Levels aren't switched on yet. The admin adds the GEX data key "
                                            "on the admin page.", "gex_missing": True}, 503)
            return self._send({"error": f"Couldn't load {name}: missing {e}"[:400]}, 502)
        except Exception as e:  # noqa: BLE001
            msg = str(e)
            if key:
                msg = msg.replace(key, "***")
            msg = re.sub(r"https?://\S+", "the data feed", msg)
            if "401" in msg or "403" in msg:
                msg = "The GEX data key was refused. Check it on the admin page."
            return self._send({"error": f"Couldn't load {name}: {msg}"[:400]}, 502)
        now = time.time()
        with D._lock:
            if len(D._cache) > 64:
                D._cache.clear()
            D._cache[ck] = (now, out)
        return self._send(dict(out, cached=False, asof=now))
