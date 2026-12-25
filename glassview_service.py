#!/usr/bin/env python3
"""Shared request service layer for local server.py and Vercel Python Functions."""

from __future__ import annotations

import datetime as dt
import json
import threading
from http import HTTPStatus
from typing import Any

from daily_analyzer import (
    get_writable_data_dir,
    get_writable_journal_file,
    read_stocks_snapshot,
    run_daily_analysis,
)
from momentum_analyzer import read_momentum_snapshot, run_momentum_analysis

_REFRESH_LOCK = threading.Lock()


def load_journal() -> dict[str, Any]:
    """Load or initialize today's daily review journal in writable storage."""
    today = dt.date.today().isoformat()
    journal_file = get_writable_journal_file()
    if journal_file.exists():
        try:
            data = json.loads(journal_file.read_text(encoding="utf-8"))
            if data.get("date") == today:
                return data
        except json.JSONDecodeError:
            pass
    fresh: dict[str, Any] = {"date": today, "reviewed": [], "notes": {}}
    save_journal(fresh)
    return fresh


def save_journal(data: dict[str, Any]) -> None:
    """Persist daily review journal safely to writable storage."""
    get_writable_data_dir().mkdir(parents=True, exist_ok=True)
    get_writable_journal_file().write_text(json.dumps(data, indent=2), encoding="utf-8")


def load_stocks_data(force_live: bool = False) -> dict[str, Any]:
    """Load analyzed stocks JSON or refresh live."""
    if not force_live:
        cached = read_stocks_snapshot()
        if cached is not None:
            return cached
    with _REFRESH_LOCK:
        return run_daily_analysis(live=True)


def get_stocks_response(force_live: bool = False) -> dict[str, Any]:
    """Build the GET /api/stocks response payload."""
    stocks_payload = load_stocks_data(force_live=force_live)
    journal = load_journal()
    return {**stocks_payload, "journal": journal}


def handle_daily_refresh(body: dict[str, Any]) -> dict[str, Any]:
    """Execute POST /api/daily-refresh and return updated stocks + journal."""
    live = bool(body.get("live", True))
    with _REFRESH_LOCK:
        stocks_payload = run_daily_analysis(live=live)
    journal = load_journal()
    return {**stocks_payload, "journal": journal}


def load_momentum_data(force_live: bool = False) -> dict[str, Any]:
    """Load analyzed momentum stocks JSON or refresh live."""
    if not force_live:
        cached = read_momentum_snapshot()
        if cached is not None:
            return cached
    with _REFRESH_LOCK:
        return run_momentum_analysis(live=True)


def get_momentum_response(force_live: bool = False) -> dict[str, Any]:
    """Build the GET /api/momentum response payload."""
    momentum_payload = load_momentum_data(force_live=force_live)
    journal = load_journal()
    return {**momentum_payload, "journal": journal}


def handle_momentum_refresh(body: dict[str, Any]) -> dict[str, Any]:
    """Execute POST /api/momentum-refresh and return updated momentum stocks + journal."""
    live = bool(body.get("live", True))
    with _REFRESH_LOCK:
        momentum_payload = run_momentum_analysis(live=live)
    journal = load_journal()
    return {**momentum_payload, "journal": journal}


def handle_journal_action(body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    """Process POST /api/journal mutations and return (HTTP status, payload)."""
    journal = load_journal()
    action = body.get("action")
    ticker = str(body.get("ticker", "")).upper().strip()
    if not ticker:
        return int(HTTPStatus.BAD_REQUEST), {"error": "ticker is required"}

    reviewed = set(journal.get("reviewed", []))
    if action == "toggle_review":
        if ticker in reviewed:
            reviewed.remove(ticker)
        else:
            reviewed.add(ticker)
        journal["reviewed"] = sorted(reviewed)
    elif action == "save_note":
        note = str(body.get("note", "")).strip()
        notes = journal.get("notes", {})
        if note:
            notes[ticker] = note
        else:
            notes.pop(ticker, None)
        journal["notes"] = notes
    else:
        return int(HTTPStatus.BAD_REQUEST), {"error": "unsupported action"}

    save_journal(journal)
    return int(HTTPStatus.OK), {"ok": True, "journal": journal}
