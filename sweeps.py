"""Liquidity sweeps ("LS" marks) for the chart images. Same rules as public/sweeps.js; keep the two in step.

A sweep is one finished regular-session candle that trades past an earlier swing high or low and closes back on the
other side of it. Low swept: up arrow under the candle. High swept: down arrow above the candle.
"""

from __future__ import annotations

import datetime as _dt
import functools
import threading

SWING = 5
LOOKBACK = 120
UP, DOWN = "#34d399", "#fb7185"


def find(high, low, close, ext=None, last_open=False) -> list[dict]:
    """high/low/close: equal-length lists. ext: True for pre/post-market candles. last_open: the last candle is still forming."""
    out, highs, lows = [], [], []
    for i in range(SWING, len(close) - (1 if last_open else 0)):
        p = i - SWING - 1
        if p >= SWING:
            before, after = range(p - SWING, p), range(p + 1, i)
            if all(high[k] < high[p] for k in before) and all(high[k] <= high[p] for k in after):
                highs.append(p)
            if all(low[k] > low[p] for k in before) and all(low[k] >= low[p] for k in after):
                lows.append(p)
        hit_h, hit_l = [k for k in highs if high[i] > high[k]], [k for k in lows if low[i] < low[k]]
        highs = [k for k in highs if high[i] <= high[k] and i - k < LOOKBACK]
        lows = [k for k in lows if low[i] >= low[k] and i - k < LOOKBACK]
        if ext is not None and ext[i]:
            continue
        mid = (high[i] + low[i]) / 2
        if hit_l:
            k = max(hit_l, key=lambda j: low[j])
            if close[i] > low[k] and close[i] > mid:
                out.append({"i": i, "side": "low", "price": low[k], "from": k})
        if hit_h:
            k = min(hit_h, key=lambda j: high[j])
            if close[i] < high[k] and close[i] < mid:
                out.append({"i": i, "side": "high", "price": high[k], "from": k})
    return out


def _mark(ax, df, shown, daily=False) -> None:
    """Draw the marks for df on ax, where candle n of `shown` (a slice of df's index) sits at x = n."""
    if df is None or len(shown) == 0:
        return
    now = _dt.datetime.now(df.index.tz)
    last = df.index[-1]
    if daily:
        last_open = last.date() == now.date() and now.time() < _dt.time(16, 0)
        ext = None
    else:
        last_open = now < last + _dt.timedelta(minutes=10)
        ext = [not _dt.time(9, 30) <= t < _dt.time(16, 0) for t in df.index.time]
    hi, lo = [float(v) for v in df["high"]], [float(v) for v in df["low"]]
    pos = {t: n for n, t in enumerate(shown)}
    if daily:  # these images leave little room under and over the candles
        y0, y1 = ax.get_ylim()
        ax.set_ylim(y0 - (y1 - y0) * 0.05, y1 + (y1 - y0) * 0.03)
    for s in find(hi, lo, [float(v) for v in df["close"]], ext, last_open):
        x = pos.get(df.index[s["i"]])
        if x is None:
            continue
        is_low = s["side"] == "low"
        color, d = (UP, 1) if is_low else (DOWN, -1)
        ax.plot([pos.get(df.index[s["from"]], -0.5), x], [s["price"]] * 2, color=color, lw=0.9, ls=(0, (3, 3)), alpha=0.8, zorder=6)
        ax.annotate("LS", xy=(x, (lo if is_low else hi)[s["i"]]), xytext=(0, -26 * d), textcoords="offset points", color=color,
                    fontsize=8, fontweight="bold", ha="center", va="center", zorder=7, annotation_clip=True,
                    arrowprops={"arrowstyle": "-|>", "color": color, "lw": 1.4, "shrinkA": 1, "shrinkB": 3})


_pending = threading.local()


def install() -> None:
    """Add the marks to the Desk's chart images. Its chart functions save and close their own figure, so the marks go on
    just before the save."""
    from matplotlib.figure import Figure

    from bot import daytrade, gridchart, longpicks, move, report

    save = Figure.savefig

    @functools.wraps(save)
    def savefig(self, *a, **k):
        marks, _pending.marks = getattr(_pending, "marks", None), None
        if marks:
            _safe(marks, self)
        return save(self, *a, **k)

    Figure.savefig = savefig

    def before_save(fn, make):
        @functools.wraps(fn)
        def run(*a, **k):
            _pending.marks = make(*a, **k)
            try:
                return fn(*a, **k)
            finally:
                _pending.marks = None
        return run

    def analyze(sym, m10, *_a, **_k):
        import numpy as np
        days = sorted(set(m10.index.date))[-2:]
        return lambda fig: _mark(fig.axes[0], m10, m10.index[np.isin(m10.index.date, days)])

    def dayplan(symbol, ctx, setups, rth, m10, *_a, **_k):
        return lambda fig: _mark(fig.axes[0], m10, _dayplan_index(m10))

    def expected_move(m, _path):
        d = m["daily"]
        return lambda fig: _mark(fig.axes[0], d, d.index[-30:], daily=True)

    move.chart = before_save(move.chart, expected_move)
    report.chart = before_save(report.chart, analyze)
    daytrade.chart = before_save(daytrade.chart, dayplan)

    # Swing picks: the function loads its own daily bars, one stock per panel, so keep a copy as they load.
    yahoo = report.yahoo

    @functools.wraps(yahoo)
    def keep(*a, **k):
        df = yahoo(*a, **k)
        seen = getattr(_pending, "daily", None)
        if seen is not None and a[1:2] == ("1d",):
            seen.append(df)
        return df

    report.yahoo = keep
    pick_chart = longpicks.chart

    @functools.wraps(pick_chart)
    def picks(rows, path, n=4, days=90):
        _pending.daily = seen = []
        _pending.marks = lambda fig: [_mark(ax, df, df.index[-days:], daily=True) for ax, df in zip(fig.axes, seen)]
        try:
            return pick_chart(rows, path, n=n, days=days)
        finally:
            _pending.daily = _pending.marks = None

    longpicks.chart = picks

    panel = gridchart.panel

    @functools.wraps(panel)
    def grid_panel(fig, rect, d, lv, n_bars=48, em=None):
        had = len(fig.axes)
        out = panel(fig, rect, d, lv, n_bars, em)
        _safe(lambda f: _mark(f.axes[had + 1], d["m10"], d["m10"].index[-n_bars:]), fig)  # the header is the first new axes
        return out

    gridchart.panel = grid_panel


def _dayplan_index(m10):
    """The candles daytrade.chart shows: yesterday's session, then today from 4:00, last 90."""
    days, t = sorted(set(m10.index.date))[-2:], _dt.time
    keep = [d in days and t(4, 0) <= c < t(16, 0) and not (d == days[0] and len(days) > 1 and c < t(9, 30))
            for d, c in zip(m10.index.date, m10.index.time)]
    return m10.index[keep][-90:]


def _safe(fn, fig) -> None:
    try:
        fn(fig)
    except Exception as e:  # noqa: BLE001  a missing mark must never cost the person the chart
        print(f"liquidity sweep marks skipped: {e!r}")
