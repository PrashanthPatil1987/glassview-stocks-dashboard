"""Glassview Leaderboard.

A stock joins the board when:
  * its sector is one of the leading sectors (sector ETF beating SPY over 1 and 3 months, and above its own 50 EMA),
  * it closes above its 50-day EMA,
  * it has strong relative strength: beating both SPY and QQQ over 1 month and 3 months.
It stays on the board until a daily close below its 50-day EMA, which removes it (listed under "Exited").
Add levels are the 10, 21 and 50-day EMAs.
"""

from __future__ import annotations

import datetime as dt
import json
import time
from concurrent.futures import ThreadPoolExecutor

import requests

UA = {"User-Agent": "Mozilla/5.0"}
STATE_KEY = "desk:leaders:state"

SECTORS = {
    "XLK": "Technology", "XLC": "Communication Services", "XLY": "Consumer Discretionary", "XLF": "Financials",
    "XLV": "Health Care", "XLI": "Industrials", "XLE": "Energy", "XLB": "Materials", "XLP": "Consumer Staples",
    "XLU": "Utilities", "XLRE": "Real Estate",
}
UNIVERSE = {
    "XLK": ["NVDA", "AAPL", "MSFT", "AVGO", "ORCL", "AMD", "CRM", "ADBE", "CSCO", "QCOM", "TXN", "INTU", "NOW", "MU",
            "AMAT", "LRCX", "KLAC", "ANET", "PANW", "CRWD", "PLTR", "SNPS", "CDNS", "MRVL", "DELL", "SMCI", "APP", "FTNT", "NET", "MSTR"],
    "XLC": ["META", "GOOGL", "NFLX", "DIS", "TMUS", "T", "VZ", "CMCSA", "EA", "TTWO", "RDDT", "SPOT", "CHTR"],
    "XLY": ["AMZN", "TSLA", "HD", "MCD", "BKNG", "LOW", "TJX", "NKE", "SBUX", "CMG", "ABNB", "ORLY", "DASH", "RCL", "UBER", "LULU", "DECK"],
    "XLF": ["JPM", "V", "MA", "BAC", "WFC", "GS", "MS", "AXP", "BLK", "SCHW", "C", "PYPL", "COIN", "HOOD", "KKR", "APO", "SOFI", "IBKR"],
    "XLV": ["LLY", "UNH", "JNJ", "ABBV", "MRK", "TMO", "ABT", "ISRG", "AMGN", "PFE", "DHR", "VRTX", "REGN", "BSX", "GILD", "HIMS"],
    "XLI": ["GE", "CAT", "RTX", "HON", "UNP", "BA", "DE", "LMT", "ETN", "UPS", "GEV", "PH", "VRT", "PWR", "AXON", "TT"],
    "XLE": ["XOM", "CVX", "COP", "EOG", "SLB", "OXY", "MPC", "PSX", "VLO", "WMB", "KMI", "CEG"],
    "XLB": ["LIN", "SHW", "FCX", "NEM", "APD", "ECL", "NUE", "DOW", "MLM", "VMC"],
    "XLP": ["WMT", "COST", "PG", "KO", "PEP", "PM", "MO", "MDLZ", "CL", "TGT", "KR"],
    "XLU": ["NEE", "SO", "DUK", "VST", "NRG", "AEP", "SRE", "D", "TLN", "OKLO"],
    "XLRE": ["PLD", "AMT", "EQIX", "WELL", "SPG", "O", "PSA", "DLR", "CCI"],
}


def _ema(vals, n):
    out = [None] * len(vals)
    if len(vals) < n:
        return out
    e = sum(vals[:n]) / n
    out[n - 1] = e
    k = 2 / (n + 1)
    for i in range(n, len(vals)):
        e = vals[i] * k + e * (1 - k)
        out[i] = e
    return out


def _now_et():
    try:
        from zoneinfo import ZoneInfo
        return dt.datetime.now(ZoneInfo("America/New_York"))
    except Exception:  # noqa: BLE001
        return dt.datetime.utcnow() - dt.timedelta(hours=5)


def _bars(sym):
    """Daily bars for ~1 year: (dates, closes, highs, lows, live price, live day %, last bar complete?)."""
    try:
        r = requests.get(f"https://query1.finance.yahoo.com/v8/finance/chart/{sym}",
                         params={"interval": "1d", "range": "1y"}, headers=UA, timeout=12)
        res = r.json()["chart"]["result"][0]
        q = res["indicators"]["quote"][0]
        rows = [(t, c, h, lo) for t, c, h, lo in zip(res["timestamp"], q["close"], q["high"], q["low"])
                if c is not None and h is not None and lo is not None]
        if len(rows) < 70:
            return None
        meta = res["meta"]
        gmt = meta.get("gmtoffset", -18000)
        dates = [time.strftime("%Y-%m-%d", time.gmtime(t + gmt)) for t, *_ in rows]
        now = _now_et()
        complete = not (dates[-1] == now.strftime("%Y-%m-%d") and now.weekday() < 5 and now.hour < 16)
        price = meta.get("regularMarketPrice") or rows[-1][1]
        closes = [c for _, c, _, _ in rows]
        prev_close = closes[-2]
        day = (price / prev_close - 1) * 100 if prev_close else None
        return {"dates": dates, "c": closes, "h": [h for _, _, h, _ in rows], "l": [lo for *_, lo in rows],
                "price": price, "day": day, "complete": complete, "name": meta.get("shortName") or meta.get("longName") or sym}
    except Exception:  # noqa: BLE001
        return None


def _ret(c, n):
    return (c[-1] / c[-1 - n] - 1) * 100 if len(c) > n and c[-1 - n] else None


def _atr(b, n=14):
    tr = [max(b["h"][i] - b["l"][i], abs(b["h"][i] - b["c"][i - 1]), abs(b["l"][i] - b["c"][i - 1])) for i in range(1, len(b["c"]))]
    return sum(tr[-n:]) / n if len(tr) >= n else None


def _r(v, d=2):
    return None if v is None else round(v, d)


def compute(kv=None) -> dict:
    """Build the board. kv(*cmd) is the Upstash helper used to keep who is on the board between runs."""
    syms = {"SPY", "QQQ", *SECTORS, *[s for v in UNIVERSE.values() for s in v]}
    with ThreadPoolExecutor(16) as ex:
        data = dict(zip(syms, ex.map(_bars, syms)))
    spy, qqq = data.get("SPY"), data.get("QQQ")
    if not spy or not qqq:
        raise RuntimeError("Market data unavailable right now")
    bench = {k: {"w1": _ret(b["c"], 5), "m1": _ret(b["c"], 21), "m3": _ret(b["c"], 63)} for k, b in (("SPY", spy), ("QQQ", qqq))}

    # ---- sectors
    sectors = []
    for etf, name in SECTORS.items():
        b = data.get(etf)
        if not b:
            continue
        e50 = _ema(b["c"], 50)[-1]
        w1, m1, m3 = _ret(b["c"], 5), _ret(b["c"], 21), _ret(b["c"], 63)
        rs1 = m1 - bench["SPY"]["m1"] if m1 is not None else None
        rs3 = m3 - bench["SPY"]["m3"] if m3 is not None else None
        score = (rs1 or 0) * 0.5 + (rs3 or 0) * 0.5
        sectors.append({"etf": etf, "name": name, "price": _r(b["price"]), "day": _r(b["day"]), "w1": _r(w1), "m1": _r(m1), "m3": _r(m3),
                        "rs_spy_1m": _r(rs1), "rs_spy_3m": _r(rs3), "above50": bool(e50 and b["price"] > e50), "score": score})
    sectors.sort(key=lambda s: -s["score"])
    leading = [s for s in sectors if (s["rs_spy_1m"] or 0) > 0 and (s["rs_spy_3m"] or 0) > 0 and s["above50"]][:4]
    if len(leading) < 2:  # in a weak tape, still name the two strongest sectors that hold their 50 EMA
        leading = [s for s in sectors if s["above50"]][:2] or sectors[:2]
    lead_set = {s["etf"] for s in leading}
    for i, s in enumerate(sectors):
        s["rank"] = i + 1
        s["leading"] = s["etf"] in lead_set
        s.pop("score", None)

    # ---- stocks
    rows = {}
    for etf, members in UNIVERSE.items():
        for sym in members:
            b = data.get(sym)
            if not b:
                continue
            c = b["c"]
            e10, e21, e50 = _ema(c, 10), _ema(c, 21), _ema(c, 50)
            last = -1 if b["complete"] else -2  # last completed daily close decides exits
            close_done = c[last]
            m1, m3 = _ret(c, 21), _ret(c, 63)
            if m1 is None or m3 is None or e50[-1] is None:
                continue
            rs = {"spy_1m": m1 - bench["SPY"]["m1"], "spy_3m": m3 - bench["SPY"]["m3"],
                  "qqq_1m": m1 - bench["QQQ"]["m1"], "qqq_3m": m3 - bench["QQQ"]["m3"]}
            strong = all(v > 0 for v in rs.values())
            atr = _atr(b)
            price = b["price"]
            levels = []
            for label, val in (("10 EMA", e10[-1]), ("21 EMA", e21[-1]), ("50 EMA", e50[-1])):
                if val:
                    levels.append({"name": label, "price": _r(val), "dist": _r((price / val - 1) * 100, 1),
                                   "zone": [_r(val), _r(val + 0.25 * atr) if atr else _r(val * 1.005)]})
            dist21 = (price / e21[-1] - 1) * 100 if e21[-1] else 0
            near = next((lv["name"] for lv in levels if abs(lv["dist"]) <= (0.5 * atr / price * 100 if atr else 1.0)), None)
            setup = ("Near " + near + " add level") if near else ("Extended, wait for a pullback" if dist21 > 8 else "Holding above the EMAs")
            rows[sym] = {
                "sym": sym, "name": (b["name"] or sym)[:28], "sector": etf, "sector_name": SECTORS[etf],
                "price": _r(price), "day": _r(b["day"]), "m1": _r(m1), "m3": _r(m3),
                "rs": {k: _r(v) for k, v in rs.items()}, "rs_score": _r(sum(rs.values()) / 4),
                "levels": levels, "atr": _r(atr), "setup": setup,
                "exit_below": _r(e50[last]), "above50": close_done > e50[last], "price_above50": price > e50[-1],
                "qualifies": etf in lead_set and close_done > e50[last] and price > e50[-1] and strong,
            }

    # ---- membership: join on qualifying, leave only on a daily close below the 50 EMA
    today = _now_et().strftime("%Y-%m-%d")
    state = {"members": {}, "exited": []}
    if kv:
        try:
            raw = kv("GET", STATE_KEY)
            state = json.loads(raw) if raw else state
        except Exception:  # noqa: BLE001
            pass
    members, exited = dict(state.get("members", {})), list(state.get("exited", []))
    for sym, m in list(members.items()):
        r = rows.get(sym)
        if r and not r["above50"]:
            exited.insert(0, {"sym": sym, "date": today, "added": m.get("added"), "added_price": m.get("price"),
                              "exit_price": r["price"], "reason": f"Closed below the 50 EMA ({r['exit_below']})"})
            members.pop(sym)
    for sym, r in rows.items():
        if r["qualifies"] and sym not in members:
            members[sym] = {"added": today, "price": r["price"]}
    exited = exited[:30]
    if kv:
        try:
            kv("SET", STATE_KEY, json.dumps({"members": members, "exited": exited}))
        except Exception:  # noqa: BLE001
            pass

    board = []
    for sym, m in members.items():
        r = rows.get(sym)
        if not r:
            continue
        r = dict(r, added=m.get("added"), added_price=m.get("price"),
                 since=_r((r["price"] / m["price"] - 1) * 100) if m.get("price") else None,
                 note=None if r["qualifies"] else ("Sector no longer leading" if r["sector"] not in lead_set
                                                   else "Relative strength fading" if r["rs_score"] is not None and r["rs_score"] <= 0
                                                   else "Watch: below the 50 EMA today" if not r["price_above50"] else "Still above the 50 EMA"))
        board.append(r)
    board.sort(key=lambda r: -(r["rs_score"] or 0))
    return {"data": {"bench": {k: {kk: _r(vv) for kk, vv in v.items()} for k, v in bench.items()},
                     "sectors": sectors, "leading": [s["etf"] for s in leading], "board": board, "exited": exited,
                     "universe": sum(len(v) for v in UNIVERSE.values()), "asof": today}}
