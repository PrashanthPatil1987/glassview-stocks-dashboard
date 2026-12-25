"""Glassview catalyst cards.

Turns the Desk's analyst rating records (Finviz) and the latest headlines (Finviz, TradingView) into one card per
catalyst: a type (Analyst, Deal, Product, Policy, Corporate, Earnings, Financing), a tone (up, down or neutral),
the headline, a short context line, the tickers involved with their latest % move, and a link to the source.
"""

from __future__ import annotations

import re
import time
from concurrent.futures import ThreadPoolExecutor

from bot import feeds as fd
from bot import news as nw
from bot import sector as sc

KINDS = ["Analyst", "Deal", "Product", "Earnings", "Policy", "Corporate", "Financing"]
NAMES = {"TSLA": "tesla", "AMD": "amd|advanced micro", "NVDA": "nvidia", "MU": "micron", "AAPL": "apple|iphone", "MSFT": "microsoft",
         "AMZN": "amazon|aws", "META": "meta|facebook|instagram|whatsapp", "GOOGL": "google|alphabet|gemini|youtube|waymo",
         "AVGO": "broadcom", "NFLX": "netflix", "PLTR": "palantir", "ORCL": "oracle", "CRM": "salesforce", "ARM": "arm holdings",
         "SMCI": "super micro|supermicro", "COIN": "coinbase", "INTC": "intel", "UBER": "uber", "SHOP": "shopify", "MSTR": "microstrategy|strategy inc",
         "HOOD": "robinhood", "SNOW": "snowflake", "PANW": "palo alto", "CRWD": "crowdstrike", "LLY": "lilly", "JPM": "jpmorgan|jp morgan",
         "BA": "boeing", "DIS": "disney"}
RULES = [
    ("Financing", r"\b(offering|private placement|convertible|notes due|senior notes|raises \$|prices? .*shares|ipo\b|files? to go public|credit facility|debt)\b"),
    ("Earnings", r"\b(earnings|eps\b|quarterly results|q[1-4] results|revenue (rose|fell|grew|up|down)|beats?|miss(es|ed)?\b|guidance|outlook|forecast)\b"),
    ("Deal", r"\b(acquir\w*|acquisition|merger|merge\b|buyout|takeover|to buy\b|deal\b|partner\w*|agreement|contract|collaborat\w*|joint venture|stake)\b"),
    ("Policy", r"\b(bill\b|tariff\w*|export\w*|sanction\w*|regulat\w*|probe|antitrust|lawsuit|sues?\b|court|ban\b|fda|ftc|doj|sec\b|congress|senate|house vote|white house|government|settlement)\b"),
    ("Product", r"\b(launch\w*|unveil\w*|introduc\w*|releases?\b|rolls? out|new model|debut\w*|approval|approved|chip|platform)\b"),
    ("Corporate", r"\b(ceo|cfo|board|shareholder\w*|activist|layoff\w*|job cuts|hiring|buyback|repurchase|dividend|split|spin-?off|restructur\w*|resign\w*|appoint\w*|names .* (ceo|chief))\b"),
]
ANALYST = re.compile(r"price target|\bupgrad\w*|\bdowngrad\w*|initiat\w* (coverage|at)|\b(raises|cuts|lowers|boosts|lifts|trims) .*\btarget|target to \$|\b(maintains|reiterates) .* at (buy|sell|hold|outperform|overweight|neutral|underweight|underperform)", re.I)
UP = re.compile(r"\b(jumps?|soars?|surges?|rall(y|ies)|rises?|gains?|climbs?|beats?|tops|raises|record|upgrad\w*|wins?|approv\w*|higher|rockets?|boosts?)\b", re.I)
DOWN = re.compile(r"\b(falls?|slides?|drops?|plunges?|sinks?|tumbles?|slumps?|miss(es|ed)?|cuts?|lowers|downgrad\w*|probe|lawsuit|sues?|recall\w*|halts?|warns?|lower|weak\w*|loss)\b", re.I)
SKIP = re.compile(r"(weekly recap|key facts|stocks? to (buy|watch)|top \d+|here'?s why|should you|is it time|\?$)", re.I)


def _kind(title: str) -> str | None:
    t = title.lower()
    if ANALYST.search(title):
        return "Analyst"
    for kind, pat in RULES:
        if re.search(pat, t):
            return kind
    return None


def _tone(title: str) -> str:
    u, d = bool(UP.search(title)), bool(DOWN.search(title))
    return "up" if u and not d else "dn" if d and not u else "nu"


def _ago(ts: float) -> str:
    return nw.ago(ts) if ts else ""


def _rating_card(sym: str, r: dict, cons: dict | None) -> dict:
    direction = nw._classify(r)
    action = (r.get("action") or "").strip()
    a = action.lower()
    if "upgrade" in a:
        label, verb = "Upgrade", "upgrades"
    elif "downgrade" in a:
        label, verb = "Downgrade", "downgrades"
    elif "init" in a or "resumed" in a or "start" in a:
        label, verb = "Initiation", "starts"
    elif direction == "up":
        label, verb = "Target raise", "raises target on"
    elif direction == "down":
        label, verb = "Target cut", "cuts target on"
    else:
        label, verb = "Reiterated", "reiterates"
    rating = (r.get("rating") or "").strip()
    target = (r.get("target") or "").strip()
    head = f"{r.get('firm') or 'Analyst'} {verb} {sym}"
    if rating:
        new = rating.split("→")[-1].strip()
        head += f" {'at' if label in ('Initiation', 'Reiterated', 'Target raise', 'Target cut') else 'to'} {new}"
    if target:
        parts = [p.strip() for p in target.split("→")]
        head += f", target {parts[-1]}" + (f" from {parts[0]}" if len(parts) > 1 and parts[0] != parts[-1] else "")
    detail = []
    if cons:
        tot = (cons["buy"] + cons["hold"] + cons["sell"]) or 1
        detail.append(f"{cons['buy'] / tot * 100:.0f}% of {tot} analysts rate it Buy")
        if cons.get("mean"):
            detail.append(f"Average target ${cons['mean']:,.2f}")
    return {"kind": "Analyst", "sub": label, "tone": {"up": "up", "down": "dn"}.get(direction, "nu"),
            "title": head, "detail": ". ".join(detail) + ("." if detail else ""),
            "syms": [sym], "src": "Finviz ratings", "url": f"https://finviz.com/quote.ashx?t={sym}", "ts": r.get("ts", 0)}


def _news_card(item: dict, syms: list[str]) -> dict | None:
    title = item.get("title") or ""
    if not title or SKIP.search(title):
        return None
    kind = _kind(title)
    if not kind:
        return None
    src = re.sub(r"\s*\((Finviz|TV|Yahoo)\)$", "", item.get("source") or "")
    via = {"TV": "TradingView", "Finviz": "Finviz", "Yahoo": "Yahoo"}.get((re.search(r"\((\w+)\)$", item.get("source") or "") or [None, ""])[1], "")
    return {"kind": kind, "sub": kind, "tone": _tone(title), "title": title, "detail": "",
            "syms": [s for s in syms if s][:6], "src": f"{src} via {via}" if via and via not in src else src,
            "url": item.get("link"), "ts": item.get("ts", 0)}


def _move(sym: str):
    try:
        p = sc.perf(sym)
        return round(p[0], 2) if p else None
    except Exception:  # noqa: BLE001
        return None


def _universe() -> set:
    try:
        import leaders
        u = {s for lst in leaders.UNIVERSE.values() for s in lst}
    except Exception:  # noqa: BLE001
        u = set()
    return u | set(nw.WATCHLIST)


def _mentions(sym: str, title: str) -> bool:
    t = title.lower()
    if re.search(rf"\b{re.escape(sym)}\b", title):
        return True
    alias = NAMES.get(sym)
    return bool(alias and re.search(rf"\b({alias})(?!['\u2019]?s? owner)\b", t))


def compute(ticker: str | None = None, days: int = 3, news_hours: int = 30) -> dict:
    syms = [ticker] if ticker else list(nw.WATCHLIST)
    syms = [s for s in syms if s not in ("SPY", "QQQ")] or syms
    cutoff = time.time() - days * 86400
    news_cut = time.time() - news_hours * 3600
    with ThreadPoolExecutor(10) as ex:
        fv = dict(zip(syms, ex.map(fd.finviz_quote, syms)))
        tv_job = ex.submit(fd.tv_news, ticker, 30)
        mk_job = None if ticker else ex.submit(fd.finviz_market, 30)
        rated = [s for s in syms if any(r["ts"] >= cutoff for r in fv[s][1])]
        cons = dict(zip(rated, ex.map(fd.robinhood_ratings, rated)))
        tv = tv_job.result()
        mk = mk_job.result() if mk_job else []

    cards, seen = [], set()
    for s in syms:
        for r in fv[s][1]:
            if r["ts"] < cutoff:
                continue
            key = (s, r.get("firm"), r.get("action"), r.get("rating"))
            if key in seen:
                continue
            seen.add(key)
            cards.append(_rating_card(s, r, cons.get(s)))

    now = time.time()
    for c in cards:
        c["ts"] = min(c.get("ts") or 0, now)
    uni = _universe() | set(syms)
    us = re.compile(r"^[A-Z]{1,5}(\.[AB])?$")
    titles = set()
    per_sym_kind: dict = {}
    pool = [(n, [s]) for s in syms for n in fv[s][0] if _mentions(s, n.get("title") or "")]
    pool += [(n, [t for t in (n.get("tickers") or []) if us.match(t)]) for n in tv + mk]
    for item, tick in sorted(pool, key=lambda x: -(x[0].get("ts") or 0)):
        item = dict(item, ts=min(item.get("ts") or 0, now))
        if item["ts"] < news_cut:
            continue
        norm = fd.norm(item.get("title") or "")
        if norm in titles:
            continue
        title = item.get("title") or ""
        extra = [w for w in re.findall(r"\b[A-Z]{2,5}\b", title) if w in uni]
        extra += [k for k in NAMES if _mentions(k, title)]
        tick = list(dict.fromkeys(list(tick) + extra))
        card = _news_card(item, tick)
        if not card or not card["syms"]:
            continue
        if card["kind"] != "Analyst" and not any(t in uni for t in card["syms"]):
            continue
        k = (tuple(card["syms"][:1]), card["kind"])
        if card["syms"] and per_sym_kind.get(k, 0) >= 2:
            continue
        per_sym_kind[k] = per_sym_kind.get(k, 0) + 1
        titles.add(norm)
        cards.append(card)

    cards.sort(key=lambda c: -(c.get("ts") or 0))
    cards = cards[:60]
    all_syms = sorted({s for c in cards for s in c["syms"]})[:60]
    with ThreadPoolExecutor(12) as ex:
        moves = dict(zip(all_syms, ex.map(_move, all_syms)))
    for c in cards:
        c["moves"] = [{"sym": s, "d1": moves.get(s)} for s in c["syms"]]
        c["age"] = _ago(c.get("ts") or 0)
    counts = {k: sum(1 for c in cards if c["kind"] == k) for k in KINDS}
    return {"data": {"cards": cards, "counts": counts, "kinds": [k for k in KINDS if counts[k]],
                     "up": sum(1 for c in cards if c["tone"] == "up"), "down": sum(1 for c in cards if c["tone"] == "dn"),
                     "scanned": len(syms), "ticker": ticker,
                     "sources": "Ratings: Finviz · Consensus: Robinhood · Headlines: Finviz, TradingView · Moves: Yahoo"}}
