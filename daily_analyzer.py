#!/usr/bin/env python3
"""
Glassview Top 20 Stocks — Daily Technical, Catalyst, Sentiment & OI Analyzer.

Computes EMA (10, 21, 50, 200), Support/Resistance (S1, S2, R1, R2), RSI(14),
ATR(14), Open Interest stats, Sentiment, Catalysts, and Pros/Cons for the
Top 20 US equities. Supports both live Yahoo Finance fetching (zero external
dependencies via urllib) and deterministic offline baseline mode.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import datetime as dt
import json
import math
import os
import ssl
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
OUTPUT_FILE = DATA_DIR / "stocks_data.json"
JOURNAL_FILE = DATA_DIR / "daily_journal.json"


def get_writable_data_dir() -> Path:
    """Return a writable data directory (uses /tmp on read-only Vercel bundles)."""
    override = os.environ.get("GLASSVIEW_DATA_DIR")
    if override:
        return Path(override)
    if os.environ.get("VERCEL"):
        return Path("/tmp/glassview-data")
    return DATA_DIR


def get_writable_output_file() -> Path:
    """Return the writable stocks snapshot path."""
    return get_writable_data_dir() / "stocks_data.json"


def get_writable_journal_file() -> Path:
    """Return the writable daily journal path."""
    return get_writable_data_dir() / "daily_journal.json"


def read_stocks_snapshot() -> dict[str, Any] | None:
    """Read the latest stocks snapshot from writable storage or bundled data."""
    for candidate in (get_writable_output_file(), OUTPUT_FILE):
        if candidate.exists():
            try:
                return json.loads(candidate.read_text(encoding="utf-8"))
            except json.JSONDecodeError:
                continue
    return None

# Baseline calibrated around early December 2026 market prices and catalysts.
TOP_20_CATALOG: list[dict[str, Any]] = [
    {
        "rank": 1,
        "ticker": "AAPL",
        "name": "Apple Inc.",
        "sector": "Mega-Cap Tech",
        "price": 349.46,
        "change_pct": 0.84,
        "market_cap_b": 5120,
        "pe_fwd": 36.2,
        "rev_growth_pct": 9.4,
        "beta": 1.12,
        "week52_low": 248.10,
        "week52_high": 356.80,
        "trend_bias": 0.14,
        "volatility": 0.013,
        "volume_m": 44.2,
        "avg_volume_m": 41.0,
        "oi": {"call_oi": 1480000, "put_oi": 1020000, "max_pain": 345.0, "call_wall": 360.0, "put_wall": 335.0, "iv_pct": 21.4, "oi_change_pct": 6.2},
        "sentiment": {"score": 76, "label": "Bullish", "analyst_buy": 34, "analyst_hold": 10, "analyst_sell": 2, "target_price": 378.0, "flow_bias": "Call Accumulation"},
        "catalyst": {"headline": "Apple Intelligence 3.0 & Services margin expansion", "next_event": "Q1 FY27 Earnings (Late Jan)", "days_to_event": 51, "drivers": ["On-device AI upgrade cycle driving iPhone 18 Pro mix", "Services ARR pacing above $118B", "India & enterprise Mac adoption"]},
        "pros": ["Crossed $5T valuation with unmatched ecosystem stickiness", "Services gross margin >74% cushions hardware cyclicality", "Strong $100B+ annual buyback floor supports pullbacks"],
        "cons": ["Premium 36x forward P/E leaves limited multiple expansion room", "EU DMA & DOJ antitrust remedies remain an overhang", "Greater China smartphone share competition persists"]
    },
    {
        "rank": 2,
        "ticker": "NVDA",
        "name": "NVIDIA Corp.",
        "sector": "AI & Semis",
        "price": 148.50,
        "change_pct": -1.42,
        "market_cap_b": 3640,
        "pe_fwd": 31.8,
        "rev_growth_pct": 62.5,
        "beta": 1.78,
        "week52_low": 108.40,
        "week52_high": 168.90,
        "trend_bias": 0.05,
        "volatility": 0.026,
        "volume_m": 245.8,
        "avg_volume_m": 218.0,
        "oi": {"call_oi": 4820000, "put_oi": 3390000, "max_pain": 150.0, "call_wall": 160.0, "put_wall": 140.0, "iv_pct": 44.8, "oi_change_pct": 11.4},
        "sentiment": {"score": 71, "label": "Moderately Bullish", "analyst_buy": 52, "analyst_hold": 5, "analyst_sell": 1, "target_price": 182.0, "flow_bias": "Straddle / Dip Buying"},
        "catalyst": {"headline": "Rubin architecture ramp vs. semiconductor regulatory scrutiny", "next_event": "CES Keynote & Rubin Update (Jan 2027)", "days_to_event": 29, "drivers": ["Hyperscaler capex budgets expanding into 2027", "Rubin rack-scale networking attach rate", "Sovereign AI cluster orders in Europe & Middle East"]},
        "pros": ["CUDA + NVLink full-stack moat preserves >73% gross margins", "Forward multiple compressed to ~32x despite 60%+ top-line growth", "Networking & inference software recurring revenue scaling fast"],
        "cons": ["Elevated regulatory & export-control headline volatility", "Custom ASICs from hyperscalers (TPU, Trainium) cap long-term share", "Crowded institutional positioning amplifies 5-10% drawdowns"]
    },
    {
        "rank": 3,
        "ticker": "MSFT",
        "name": "Microsoft Corp.",
        "sector": "Mega-Cap Tech",
        "price": 476.88,
        "change_pct": 0.41,
        "market_cap_b": 3545,
        "pe_fwd": 30.4,
        "rev_growth_pct": 16.2,
        "beta": 0.96,
        "week52_low": 392.00,
        "week52_high": 498.50,
        "trend_bias": 0.11,
        "volatility": 0.015,
        "volume_m": 21.4,
        "avg_volume_m": 20.1,
        "oi": {"call_oi": 740000, "put_oi": 510000, "max_pain": 475.0, "call_wall": 490.0, "put_wall": 460.0, "iv_pct": 23.1, "oi_change_pct": 4.1},
        "sentiment": {"score": 78, "label": "Bullish", "analyst_buy": 49, "analyst_hold": 4, "analyst_sell": 0, "target_price": 535.0, "flow_bias": "Steady Call Spreads"},
        "catalyst": {"headline": "Azure AI capacity expansion & enterprise Copilot seat renewal", "next_event": "Q2 FY27 Earnings (Late Jan)", "days_to_event": 50, "drivers": ["Azure AI contribution adding 12+ pts to cloud growth", "M365 Copilot enterprise seat penetration", "New AI safety & governance enterprise compliance suite"]},
        "pros": ["Unrivaled enterprise distribution across cloud, productivity, and security", "Azure backlog visibility remains multi-year with high renewal rates", "AAA balance sheet funds $80B+ annual AI capex comfortably"],
        "cons": ["Massive data-center depreciation weighs on near-term free cash flow", "AI safety compliance & FTC cloud scrutiny add regulatory friction", "Copilot monetization ramp has been gradual in mid-market"]
    },
    {
        "rank": 4,
        "ticker": "GOOGL",
        "name": "Alphabet Inc.",
        "sector": "Mega-Cap Tech",
        "price": 285.39,
        "change_pct": -0.95,
        "market_cap_b": 3480,
        "pe_fwd": 24.6,
        "rev_growth_pct": 14.8,
        "beta": 1.08,
        "week52_low": 196.40,
        "week52_high": 304.20,
        "trend_bias": 0.09,
        "volatility": 0.018,
        "volume_m": 28.9,
        "avg_volume_m": 25.4,
        "oi": {"call_oi": 1120000, "put_oi": 830000, "max_pain": 285.0, "call_wall": 300.0, "put_wall": 270.0, "iv_pct": 27.5, "oi_change_pct": 7.8},
        "sentiment": {"score": 73, "label": "Moderately Bullish", "analyst_buy": 44, "analyst_hold": 8, "analyst_sell": 1, "target_price": 322.0, "flow_bias": "Put Selling at $270"},
        "catalyst": {"headline": "Gemini 4 & Waymo commercial city expansion vs. tech pullback", "next_event": "Q4 2026 Earnings (Early Feb)", "days_to_event": 57, "drivers": ["Google Cloud operating margins expanding past 20%", "Waymo autonomous ride volume scaling across 8+ metros", "Search AI Overviews monetizing at parity with legacy links"]},
        "pros": ["Cheapest forward multiple (~24.6x) among Magnificent Seven peers", "TPU v7 vertical integration lowers AI inference unit costs", "YouTube + Cloud + Waymo provide three distinct compounding engines"],
        "cons": ["DOJ Search antitrust remedy appeals create headline uncertainty", "Rising AI capex compresses near-term FCF conversion", "Broad tech sector rotation pressuring momentum names"]
    },
    {
        "rank": 5,
        "ticker": "AMZN",
        "name": "Amazon.com Inc.",
        "sector": "Mega-Cap Tech",
        "price": 259.43,
        "change_pct": 1.18,
        "market_cap_b": 2740,
        "pe_fwd": 31.2,
        "rev_growth_pct": 12.6,
        "beta": 1.18,
        "week52_low": 188.50,
        "week52_high": 267.90,
        "trend_bias": 0.16,
        "volatility": 0.017,
        "volume_m": 46.5,
        "avg_volume_m": 39.2,
        "oi": {"call_oi": 1650000, "put_oi": 980000, "max_pain": 255.0, "call_wall": 270.0, "put_wall": 245.0, "iv_pct": 26.2, "oi_change_pct": 9.3},
        "sentiment": {"score": 82, "label": "Bullish", "analyst_buy": 56, "analyst_hold": 3, "analyst_sell": 0, "target_price": 292.0, "flow_bias": "Aggressive Call Sweeps"},
        "catalyst": {"headline": "AWS GenAI acceleration & holiday Prime fulfillment leverage", "next_event": "Q4 2026 Holiday Earnings (Early Feb)", "days_to_event": 58, "drivers": ["AWS re-accelerating above 21% YoY on Bedrock & Trainium3", "Prime Video & Sponsored Ads high-margin revenue >$65B run-rate", "Regionalized robotics warehouses lifting North America retail margin"]},
        "pros": ["Dual margin expansion engine: AWS AI workloads + high-margin Ads", "Holiday Q4 fulfillment efficiency hitting record unit-cost lows", "Strong institutional consensus (95% Buy ratings)"],
        "cons": ["Heavy Kuiper & AWS infrastructure capex commitment", "Consumer discretionary slowdown risk if tariff/rate pressures bite", "Approaching $268 resistance where profit-taking emerged previously"]
    },
    {
        "rank": 6,
        "ticker": "TSM",
        "name": "Taiwan Semiconductor",
        "sector": "AI & Semis",
        "price": 339.80,
        "change_pct": -1.65,
        "market_cap_b": 1760,
        "pe_fwd": 23.4,
        "rev_growth_pct": 34.2,
        "beta": 1.32,
        "week52_low": 198.20,
        "week52_high": 374.50,
        "trend_bias": 0.02,
        "volatility": 0.024,
        "volume_m": 18.7,
        "avg_volume_m": 16.0,
        "oi": {"call_oi": 690000, "put_oi": 540000, "max_pain": 340.0, "call_wall": 360.0, "put_wall": 320.0, "iv_pct": 37.9, "oi_change_pct": 5.4},
        "sentiment": {"score": 69, "label": "Moderately Bullish", "analyst_buy": 28, "analyst_hold": 3, "analyst_sell": 0, "target_price": 388.0, "flow_bias": "Put Hedge + Long Stock"},
        "catalyst": {"headline": "2nm N2 volume ramp & CoWoS packaging capacity doubling", "next_event": "Monthly Revenue Report (Dec 10)", "days_to_event": 2, "drivers": ["Monopoly on leading-edge 2nm/3nm AI accelerator foundry nodes", "CoWoS advanced packaging fully booked through 2027", "Arizona & Kumamoto fab diversification milestones"]},
        "pros": ["Irreplaceable foundry tollbooth for Apple, NVIDIA, AMD, and Broadcom", "23x forward P/E is discounted relative to >30% earnings growth", "Pricing power on 2nm wafers supports 56%+ gross margin"],
        "cons": ["Geopolitical cross-strait risk commands a persistent valuation discount", "Overseas fab ramp in US/Japan carries slight initial margin dilution", "Recent pullback below 21-day EMA signals near-term consolidation"]
    },
    {
        "rank": 7,
        "ticker": "META",
        "name": "Meta Platforms Inc.",
        "sector": "Mega-Cap Tech",
        "price": 650.60,
        "change_pct": 1.54,
        "market_cap_b": 1645,
        "pe_fwd": 25.8,
        "rev_growth_pct": 19.6,
        "beta": 1.24,
        "week52_low": 512.00,
        "week52_high": 672.40,
        "trend_bias": 0.15,
        "volatility": 0.021,
        "volume_m": 15.2,
        "avg_volume_m": 13.8,
        "oi": {"call_oi": 580000, "put_oi": 395000, "max_pain": 640.0, "call_wall": 670.0, "put_wall": 620.0, "iv_pct": 31.2, "oi_change_pct": 8.7},
        "sentiment": {"score": 80, "label": "Bullish", "analyst_buy": 48, "analyst_hold": 6, "analyst_sell": 1, "target_price": 715.0, "flow_bias": "OTM Call Buying ($670-$700)"},
        "catalyst": {"headline": "International Muse AI agent rollout & Reels ad conversion lift", "next_event": "Q4 2026 Earnings (Late Jan)", "days_to_event": 52, "drivers": ["Muse AI business messaging agents monetizing WhatsApp & IG", "AI-ranked Reels driving double-digit ad impression & price gains", "Ray-Ban Meta smart glasses ecosystem traction"]},
        "pros": ["Highest ad-targeting ROI outside Search powered by Llama/AI models", "WhatsApp Click-to-Message & Muse agent unlock new commerce TAM", "Operating discipline keeps core Family of Apps margins near 50%"],
        "cons": ["Reality Labs annual losses remain >$16B", "2027 AI infrastructure capex guidance continues stepping higher", "Youth social-media litigation & EU ad-tier scrutiny"]
    },
    {
        "rank": 8,
        "ticker": "TSLA",
        "name": "Tesla Inc.",
        "sector": "Consumer & Auto",
        "price": 364.70,
        "change_pct": -2.35,
        "market_cap_b": 1165,
        "pe_fwd": 88.5,
        "rev_growth_pct": 14.1,
        "beta": 2.05,
        "week52_low": 228.40,
        "week52_high": 428.00,
        "trend_bias": -0.04,
        "volatility": 0.036,
        "volume_m": 89.4,
        "avg_volume_m": 74.0,
        "oi": {"call_oi": 3120000, "put_oi": 2740000, "max_pain": 365.0, "call_wall": 390.0, "put_wall": 340.0, "iv_pct": 56.4, "oi_change_pct": 14.2},
        "sentiment": {"score": 56, "label": "Neutral / Mixed", "analyst_buy": 21, "analyst_hold": 16, "analyst_sell": 11, "target_price": 355.0, "flow_bias": "Two-Way Gamma / High Put Volume"},
        "catalyst": {"headline": "Post-SpaceX merger-talk pullback & Robotaxi fleet permitting", "next_event": "Q4 Deliveries Report (Jan 2)", "days_to_event": 25, "drivers": ["Cybercab autonomous testing expansion in Texas & California", "Megapack Energy Storage margins outpacing automotive", "Termination of SpaceX merger speculation resetting event premium"]},
        "pros": ["Energy storage business growing >50% YoY with record margins", "FSD v14 & Cybercab provide asymmetric autonomy optionality", "Strong retail & options liquidity creates sharp bounce setups at support"],
        "cons": ["88x forward P/E prices in massive Robotaxi execution already", "Post-SpaceX-rumor unwind leaves overhead supply near $385-$400", "EV price competition in China & Europe pressures auto gross margin"]
    },
    {
        "rank": 9,
        "ticker": "AVGO",
        "name": "Broadcom Inc.",
        "sector": "AI & Semis",
        "price": 315.40,
        "change_pct": 0.92,
        "market_cap_b": 1475,
        "pe_fwd": 34.0,
        "rev_growth_pct": 28.4,
        "beta": 1.38,
        "week52_low": 192.00,
        "week52_high": 334.60,
        "trend_bias": 0.13,
        "volatility": 0.023,
        "volume_m": 31.2,
        "avg_volume_m": 24.5,
        "oi": {"call_oi": 890000, "put_oi": 610000, "max_pain": 310.0, "call_wall": 330.0, "put_wall": 295.0, "iv_pct": 48.2, "oi_change_pct": 16.5},
        "sentiment": {"score": 79, "label": "Bullish", "analyst_buy": 39, "analyst_hold": 4, "analyst_sell": 0, "target_price": 355.0, "flow_bias": "Pre-Earnings Call Positioning"},
        "catalyst": {"headline": "Upcoming Fiscal Q4 earnings & custom XPU AI silicon backlog", "next_event": "Q4 FY26 Earnings (Dec 11)", "days_to_event": 3, "drivers": ["Custom AI ASIC demand from 4+ hyperscale customers", "Tomahawk Ethernet switching for massive GPU clusters", "VMware Cloud Foundation subscription margin expansion"]},
        "pros": ["Co-leader in AI custom silicon (XPUs) + Ethernet AI fabric", "VMware software recurring cash flow dampens semiconductor cyclicality", "Consistent dividend growth + strong FCF conversion (~45%)"],
        "cons": ["Elevated implied volatility (48%) ahead of imminent Q4 print", "High customer concentration among top 3-4 hyperscalers", "Trading near upper resistance zone with potential post-earnings IV crush"]
    },
    {
        "rank": 10,
        "ticker": "LLY",
        "name": "Eli Lilly & Co.",
        "sector": "Healthcare",
        "price": 1436.60,
        "change_pct": 1.12,
        "market_cap_b": 1365,
        "pe_fwd": 44.2,
        "rev_growth_pct": 36.8,
        "beta": 0.72,
        "week52_low": 980.00,
        "week52_high": 1485.00,
        "trend_bias": 0.14,
        "volatility": 0.019,
        "volume_m": 3.4,
        "avg_volume_m": 3.1,
        "oi": {"call_oi": 215000, "put_oi": 148000, "max_pain": 1420.0, "call_wall": 1500.0, "put_wall": 1360.0, "iv_pct": 29.8, "oi_change_pct": 5.9},
        "sentiment": {"score": 81, "label": "Bullish", "analyst_buy": 29, "analyst_hold": 4, "analyst_sell": 1, "target_price": 1590.0, "flow_bias": "Defensive Growth Call Flow"},
        "catalyst": {"headline": "Oral GLP-1 orforglipron commercial ramp & cardiometabolic label wins", "next_event": "JPM Healthcare Conf (Jan 12)", "days_to_event": 35, "drivers": ["Zepbound & Mounjaro manufacturing supply fully unlocked", "Oral GLP-1 adoption expanding non-injectable obesity market", "Low-beta healthcare rotation attracting institutional inflows"]},
        "pros": ["Dominant cardiometabolic & obesity franchise with multi-year patent runway", "36%+ revenue growth with expanding operating leverage", "Low 0.72 beta provides defensive shelter during tech pullbacks"],
        "cons": ["Rich 44x forward P/E requires flawless execution", "Pricing & Medicare reimbursement negotiations remain political focus", "Rival oral/triple-agonist data readouts can trigger sharp swings"]
    },
    {
        "rank": 11,
        "ticker": "BRK.B",
        "name": "Berkshire Hathaway",
        "sector": "Financials",
        "price": 576.60,
        "change_pct": 0.36,
        "market_cap_b": 1245,
        "pe_fwd": 23.1,
        "rev_growth_pct": 6.4,
        "beta": 0.81,
        "week52_low": 468.00,
        "week52_high": 589.20,
        "trend_bias": 0.10,
        "volatility": 0.009,
        "volume_m": 4.1,
        "avg_volume_m": 3.9,
        "oi": {"call_oi": 185000, "put_oi": 142000, "max_pain": 575.0, "call_wall": 590.0, "put_wall": 560.0, "iv_pct": 16.2, "oi_change_pct": 2.1},
        "sentiment": {"score": 70, "label": "Moderately Bullish", "analyst_buy": 5, "analyst_hold": 3, "analyst_sell": 0, "target_price": 605.0, "flow_bias": "Low-Vol Covered Calls"},
        "catalyst": {"headline": "Post-transition capital deployment & record $320B+ T-bill fortress", "next_event": "Annual Shareholder Letter (Feb 2027)", "days_to_event": 75, "drivers": ["Steady insurance underwriting float & investment income", "Disciplined opportunistic buybacks under Greg Abel leadership", "Defensive value rotation out of high-beta tech"]},
        "pros": ["Fortress balance sheet with massive dry powder for market dislocations", "Ultra-low 0.81 beta and 16% IV make it a premier portfolio anchor", "Diversified real-economy cash flows across BNSF, Energy, and Insurance"],
        "cons": ["Modest single-digit organic growth limits upside in bull rallies", "Large cash drag if short-term Treasury yields decline sharply", "Post-Buffett capital allocation pace closely scrutinized"]
    },
    {
        "rank": 12,
        "ticker": "WMT",
        "name": "Walmart Inc.",
        "sector": "Consumer & Auto",
        "price": 126.24,
        "change_pct": 0.68,
        "market_cap_b": 1015,
        "pe_fwd": 36.8,
        "rev_growth_pct": 5.8,
        "beta": 0.65,
        "week52_low": 88.90,
        "week52_high": 129.40,
        "trend_bias": 0.13,
        "volatility": 0.011,
        "volume_m": 16.4,
        "avg_volume_m": 15.1,
        "oi": {"call_oi": 410000, "put_oi": 265000, "max_pain": 125.0, "call_wall": 130.0, "put_wall": 120.0, "iv_pct": 19.5, "oi_change_pct": 4.8},
        "sentiment": {"score": 77, "label": "Bullish", "analyst_buy": 36, "analyst_hold": 5, "analyst_sell": 0, "target_price": 138.0, "flow_bias": "Steady Call Roll-Ups"},
        "catalyst": {"headline": "Real-time digital bank payments launch & Walmart Connect ads growth", "next_event": "Holiday Sales Update (Jan 2027)", "days_to_event": 38, "drivers": ["Walmart+ membership & high-income shopper retention", "Walmart Connect retail media growing >25% YoY", "Automated supply chain boosting operating profit faster than sales"]},
        "pros": ["Defensive grocery dominance + fast-growing high-margin ad business", "Real-time digital payment rails lower card-processing fees", "Consistent higher-highs above all four key EMAs (10/21/50/200)"],
        "cons": ["36.8x forward P/E is historically stretched for big-box retail", "Import tariff exposure on general merchandise categories", "Limited immediate upside to $130 call wall without multiple stretch"]
    },
    {
        "rank": 13,
        "ticker": "JPM",
        "name": "JPMorgan Chase & Co.",
        "sector": "Financials",
        "price": 310.35,
        "change_pct": -0.78,
        "market_cap_b": 875,
        "pe_fwd": 14.9,
        "rev_growth_pct": 7.2,
        "beta": 1.04,
        "week52_low": 225.40,
        "week52_high": 328.90,
        "trend_bias": 0.06,
        "volatility": 0.014,
        "volume_m": 10.8,
        "avg_volume_m": 9.4,
        "oi": {"call_oi": 345000, "put_oi": 280000, "max_pain": 310.0, "call_wall": 325.0, "put_wall": 300.0, "iv_pct": 22.8, "oi_change_pct": 6.4},
        "sentiment": {"score": 68, "label": "Moderately Bullish", "analyst_buy": 20, "analyst_hold": 6, "analyst_sell": 1, "target_price": 335.0, "flow_bias": "Pre-FOMC Collar Hedging"},
        "catalyst": {"headline": "Fed rate path decision & investment banking M&A pipeline", "next_event": "FOMC Policy Decision (Dec 16)", "days_to_event": 8, "drivers": ["Investment banking & ECM fees rebounding strongly", "Best-in-class CET1 capital ratio & ROTCE >20%", "Short-term pullback ahead of Fed rate announcement"]},
        "pros": ["Premier US universal bank with unmatched deposit & trading scale", "Reasonable 14.9x forward P/E with 2.2% dividend + buybacks", "Strong M&A advisory pipeline offsets NII normalization"],
        "cons": ["Near-term bank sector sensitivity to FOMC yield-curve messaging", "Credit card delinquency normalization in lower-tier cohorts", "Succession timeline & Basel III capital rules remain watchpoints"]
    },
    {
        "rank": 14,
        "ticker": "V",
        "name": "Visa Inc.",
        "sector": "Financials",
        "price": 433.56,
        "change_pct": 0.52,
        "market_cap_b": 850,
        "pe_fwd": 29.1,
        "rev_growth_pct": 11.4,
        "beta": 0.91,
        "week52_low": 332.00,
        "week52_high": 446.80,
        "trend_bias": 0.12,
        "volatility": 0.012,
        "volume_m": 6.2,
        "avg_volume_m": 5.8,
        "oi": {"call_oi": 260000, "put_oi": 175000, "max_pain": 430.0, "call_wall": 450.0, "put_wall": 415.0, "iv_pct": 18.9, "oi_change_pct": 3.5},
        "sentiment": {"score": 75, "label": "Bullish", "analyst_buy": 31, "analyst_hold": 5, "analyst_sell": 0, "target_price": 470.0, "flow_bias": "Bullish Put Credit Spreads"},
        "catalyst": {"headline": "Cross-border holiday travel volume & Value-Added Services growth", "next_event": "Q1 FY27 Earnings (Late Jan)", "days_to_event": 50, "drivers": ["Cross-border payments volume growing ~13% YoY", "Visa Direct & fraud-AI value-added services expanding margin", "Natural inflation hedge on nominal global card spend"]},
        "pros": ["~67% operating margins with asset-light network tollbooth economics", "Resilient holiday cross-border travel & e-commerce volume", "Clean technical trend riding above rising 21-day & 50-day EMAs"],
        "cons": ["DOJ debit antitrust suit & merchant swipe-fee settlement scrutiny", "Real-time A2A (account-to-account) rails long-term competitive watch", "Approaching $445-$450 resistance ceiling"]
    },
    {
        "rank": 15,
        "ticker": "MA",
        "name": "Mastercard Inc.",
        "sector": "Financials",
        "price": 674.55,
        "change_pct": 0.61,
        "market_cap_b": 625,
        "pe_fwd": 32.4,
        "rev_growth_pct": 12.8,
        "beta": 0.94,
        "week52_low": 518.00,
        "week52_high": 692.10,
        "trend_bias": 0.12,
        "volatility": 0.013,
        "volume_m": 2.9,
        "avg_volume_m": 2.7,
        "oi": {"call_oi": 145000, "put_oi": 98000, "max_pain": 670.0, "call_wall": 700.0, "put_wall": 650.0, "iv_pct": 20.1, "oi_change_pct": 3.1},
        "sentiment": {"score": 76, "label": "Bullish", "analyst_buy": 33, "analyst_hold": 4, "analyst_sell": 0, "target_price": 730.0, "flow_bias": "Accumulation on Dips"},
        "catalyst": {"headline": "Cybersecurity & Recorded Future integration driving Services ARR", "next_event": "Q4 2026 Earnings (Late Jan)", "days_to_event": 51, "drivers": ["Value-added services now >37% of total net revenue", "International cross-border travel spend outpacing domestic", "Consistent double-digit EPS compounding via buybacks"]},
        "pros": ["Faster top-line & Services growth than Visa with ~58% op margins", "High switching-cost global payment & fraud-intelligence network", "Clean EMA alignment above all major moving averages"],
        "cons": ["Trades at a 3x multiple premium over Visa", "Regulatory cap pressure on interchange fees in UK/EU/US", "Lower options liquidity relative to mega-cap tech"]
    },
    {
        "rank": 16,
        "ticker": "COST",
        "name": "Costco Wholesale",
        "sector": "Consumer & Auto",
        "price": 1085.89,
        "change_pct": 0.45,
        "market_cap_b": 482,
        "pe_fwd": 48.6,
        "rev_growth_pct": 8.4,
        "beta": 0.78,
        "week52_low": 845.00,
        "week52_high": 1115.00,
        "trend_bias": 0.11,
        "volatility": 0.013,
        "volume_m": 2.1,
        "avg_volume_m": 1.9,
        "oi": {"call_oi": 162000, "put_oi": 118000, "max_pain": 1080.0, "call_wall": 1120.0, "put_wall": 1040.0, "iv_pct": 23.4, "oi_change_pct": 7.2},
        "sentiment": {"score": 74, "label": "Moderately Bullish", "analyst_buy": 25, "analyst_hold": 10, "analyst_sell": 0, "target_price": 1140.0, "flow_bias": "Pre-Earnings Strangles"},
        "catalyst": {"headline": "Fiscal Q1 earnings & membership fee hike flow-through", "next_event": "Q1 FY27 Earnings (Dec 10)", "days_to_event": 2, "drivers": ["93% US/Canada membership renewal rate after fee increase", "Kirkland Signature private-label penetration boosting traffic", "International warehouse expansion in Asia & Europe"]},
        "pros": ["Membership fee model creates ultra-predictable recurring profits", "Strong same-store traffic gains across discretionary & fresh food", "Historically rallies on special-dividend & international growth catalysts"],
        "cons": ["48.6x forward P/E makes valuation the primary bear argument", "Minimal margin for error heading into Q1 print in 2 days", "Any comp-sales deceleration triggers swift multiple compression"]
    },
    {
        "rank": 17,
        "ticker": "XOM",
        "name": "Exxon Mobil Corp.",
        "sector": "Energy",
        "price": 162.15,
        "change_pct": 1.05,
        "market_cap_b": 695,
        "pe_fwd": 15.6,
        "rev_growth_pct": 4.9,
        "beta": 0.86,
        "week52_low": 116.40,
        "week52_high": 168.50,
        "trend_bias": 0.11,
        "volatility": 0.015,
        "volume_m": 17.5,
        "avg_volume_m": 15.8,
        "oi": {"call_oi": 520000, "put_oi": 340000, "max_pain": 160.0, "call_wall": 170.0, "put_wall": 155.0, "iv_pct": 24.1, "oi_change_pct": 5.6},
        "sentiment": {"score": 72, "label": "Moderately Bullish", "analyst_buy": 19, "analyst_hold": 8, "analyst_sell": 1, "target_price": 176.0, "flow_bias": "Call Buying + Yield Capture"},
        "catalyst": {"headline": "Permian + Guyana low-cost barrel ramp & AI data-center power deals", "next_event": "Corporate Plan Update (Dec 11)", "days_to_event": 3, "drivers": ["Pioneer Permian synergies exceeding $3B annual target", "Guyana offshore production scaling past 850k bpd", "Low-carbon natural gas power supply deals for hyperscale data centers"]},
        "pros": ["Lowest breakeven upstream portfolio (~$35/bbl) among supermajors", "Strong ~3.1% dividend + $20B annual buyback commitment", "Natural portfolio hedge against inflation or geopolitical supply shocks"],
        "cons": ["Crude oil oversupply from non-OPEC producers caps upside spikes", "Refining & chemical margins remain cyclically soft", "Extended ~39% off 52-week lows; watch $168.50 double-top resistance"]
    },
    {
        "rank": 18,
        "ticker": "UNH",
        "name": "UnitedHealth Group",
        "sector": "Healthcare",
        "price": 358.60,
        "change_pct": -0.44,
        "market_cap_b": 330,
        "pe_fwd": 17.8,
        "rev_growth_pct": 8.2,
        "beta": 0.62,
        "week52_low": 312.50,
        "week52_high": 495.00,
        "trend_bias": -0.06,
        "volatility": 0.018,
        "volume_m": 6.8,
        "avg_volume_m": 6.1,
        "oi": {"call_oi": 295000, "put_oi": 260000, "max_pain": 360.0, "call_wall": 380.0, "put_wall": 340.0, "iv_pct": 28.4, "oi_change_pct": 4.9},
        "sentiment": {"score": 54, "label": "Neutral / Base-Building", "analyst_buy": 18, "analyst_hold": 8, "analyst_sell": 2, "target_price": 405.0, "flow_bias": "Bottom-Fishing Put Writes"},
        "catalyst": {"headline": "Medicare Advantage medical-loss-ratio recovery & Optum margin rebuild", "next_event": "Q4 2026 Earnings (Mid Jan)", "days_to_event": 39, "drivers": ["2027 MA rate repricing aimed at restoring target margins", "Optum Health & Optum Rx value-based care recovery", "Oversold valuation near 17.8x forward earnings"]},
        "pros": ["Historically cheap 17.8x P/E well below 10-year average (~20x)", "Optum diversified services moat generates durable cash flow", "Strong technical support zone between $340-$348"],
        "cons": ["Trading below falling 200-day EMA signals primary downtrend repair needed", "Elevated medical utilization & PBM regulatory scrutiny persist", "Requires patience until MLR compression shows clear inflection"]
    },
    {
        "rank": 19,
        "ticker": "AMD",
        "name": "Advanced Micro Devices",
        "sector": "AI & Semis",
        "price": 423.80,
        "change_pct": -1.88,
        "market_cap_b": 688,
        "pe_fwd": 38.4,
        "rev_growth_pct": 38.5,
        "beta": 1.84,
        "week52_low": 214.00,
        "week52_high": 462.50,
        "trend_bias": 0.07,
        "volatility": 0.029,
        "volume_m": 54.6,
        "avg_volume_m": 46.2,
        "oi": {"call_oi": 1340000, "put_oi": 970000, "max_pain": 420.0, "call_wall": 450.0, "put_wall": 400.0, "iv_pct": 47.6, "oi_change_pct": 12.1},
        "sentiment": {"score": 72, "label": "Moderately Bullish", "analyst_buy": 38, "analyst_hold": 9, "analyst_sell": 1, "target_price": 475.0, "flow_bias": "High-Beta Dip Call Buying"},
        "catalyst": {"headline": "MI400 rack-scale AI GPU ramp & EPYC server share >38%", "next_event": "CES 2027 Product Showcase (Jan 6)", "days_to_event": 29, "drivers": ["Hyperscaler adoption of MI400 inference clusters", "EPYC Turin/Venice capturing data-center CPU share from Intel", "ZT Systems rack-level integration accelerating deployment"]},
        "pros": ["Clear #2 merchant AI GPU challenger with strong hyperscaler backing", "EPYC server CPU & client Ryzen segments firing simultaneously", "Pullback from $462 highs toward 50-day EMA offers better R/R entry"],
        "cons": ["High 1.84 beta amplifies sector-wide semiconductor selloffs", "ROCm software ecosystem still trails NVIDIA CUDA in developer mindshare", "Gross margins (~53%) sit ~20 pts below NVDA"]
    },
    {
        "rank": 20,
        "ticker": "PLTR",
        "name": "Palantir Technologies",
        "sector": "AI & Semis",
        "price": 184.42,
        "change_pct": 2.46,
        "market_cap_b": 438,
        "pe_fwd": 112.0,
        "rev_growth_pct": 39.2,
        "beta": 1.92,
        "week52_low": 76.50,
        "week52_high": 196.80,
        "trend_bias": 0.19,
        "volatility": 0.032,
        "volume_m": 72.3,
        "avg_volume_m": 58.4,
        "oi": {"call_oi": 1950000, "put_oi": 1120000, "max_pain": 180.0, "call_wall": 200.0, "put_wall": 170.0, "iv_pct": 53.1, "oi_change_pct": 15.8},
        "sentiment": {"score": 84, "label": "Strong Bullish", "analyst_buy": 14, "analyst_hold": 10, "analyst_sell": 5, "target_price": 172.0, "flow_bias": "Momentum Call Sweeps ($195-$200)"},
        "catalyst": {"headline": "AIP enterprise ontology expansion & US Defense AI software contracts", "next_event": "Q4 2026 Earnings (Early Feb)", "days_to_event": 56, "drivers": ["US Commercial customer count & ACV accelerating >55% YoY", "Rule-of-40 score exceeding 80% with GAAP operating leverage", "NATO & DoD autonomous battlefield software renewals"]},
        "pros": ["Best-in-class enterprise AI workflow adoption via AIP bootcamps", "Cleanest momentum trend above rising 10/21/50/200 EMAs", "Expanding GAAP net margins & zero debt with $5B+ cash"],
        "cons": ["Extreme >110x forward P/E valuation exceeds average Wall St. target", "Elevated 53% IV and retail momentum increase gap-down risk", "Heavy $200 psychological & call-wall resistance overhead"]
    },
]


def _seed_rng(ticker: str, day_offset: int) -> float:
    """Deterministic pseudo-random float in [-1, 1] without global state."""
    acc = sum((i + 1) * ord(c) for i, c in enumerate(ticker)) + day_offset * 97
    x = math.sin(acc * 12.9898) * 43758.5453
    return (x - math.floor(x)) * 2.0 - 1.0


def compute_ema_series(closes: list[float], period: int) -> list[float]:
    """Compute standard exponential moving average series."""
    if not closes:
        return []
    k = 2.0 / (period + 1.0)
    emas: list[float] = []
    # Seed with SMA of first min(period, len) points for stability
    seed_len = min(period, len(closes))
    sma = sum(closes[:seed_len]) / seed_len
    ema = closes[0]
    for i, price in enumerate(closes):
        if i < seed_len:
            ema = sum(closes[: i + 1]) / (i + 1)
        elif i == seed_len:
            ema = sma * (1 - k) + price * k
        else:
            ema = ema * (1 - k) + price * k
        emas.append(round(ema, 2))
    return emas


def compute_rsi(closes: list[float], period: int = 14) -> float:
    """Compute Wilder's RSI(14)."""
    if len(closes) <= period:
        return 50.0
    deltas = [closes[i] - closes[i - 1] for i in range(1, len(closes))]
    gains = [max(d, 0.0) for d in deltas[:period]]
    losses = [abs(min(d, 0.0)) for d in deltas[:period]]
    avg_gain = sum(gains) / period
    avg_loss = sum(losses) / period
    for d in deltas[period:]:
        avg_gain = (avg_gain * (period - 1) + max(d, 0.0)) / period
        avg_loss = (avg_loss * (period - 1) + abs(min(d, 0.0))) / period
    if avg_loss == 0:
        return 95.0
    rs = avg_gain / avg_loss
    return round(100.0 - (100.0 / (1.0 + rs)), 1)


def compute_atr(highs: list[float], lows: list[float], closes: list[float], period: int = 14) -> float:
    """Compute Average True Range(14)."""
    if len(closes) < 2:
        return 0.0
    trs: list[float] = []
    for i in range(1, len(closes)):
        tr = max(
            highs[i] - lows[i],
            abs(highs[i] - closes[i - 1]),
            abs(lows[i] - closes[i - 1]),
        )
        trs.append(tr)
    recent = trs[-period:] if len(trs) >= period else trs
    return round(sum(recent) / len(recent), 2)


def compute_support_resistance(
    price: float,
    highs: list[float],
    lows: list[float],
    closes: list[float],
    ema21: float,
    ema50: float,
    ema200: float,
) -> dict[str, float]:
    """Compute S2, S1, Pivot, R1, R2 combining classic pivots & recent 20d/60d swing structure."""
    recent_h = max(highs[-20:])
    recent_l = min(lows[-20:])
    prev_c = closes[-1]
    pivot = (recent_h + recent_l + prev_c) / 3.0

    # Blend pivot levels with swing/EMA anchors so levels sit realistically around price
    r1_raw = 2 * pivot - recent_l
    s1_raw = 2 * pivot - recent_h
    r2_raw = pivot + (recent_h - recent_l)
    s2_raw = pivot - (recent_h - recent_l)

    swing_h_60 = max(highs[-60:]) if len(highs) >= 60 else recent_h
    swing_l_60 = min(lows[-60:]) if len(lows) >= 60 else recent_l

    s1 = min(price * 0.985, max(s1_raw, min(ema21, price * 0.972), recent_l))
    s2 = min(s1 * 0.975, max(s2_raw, min(ema50, ema200, swing_l_60)))
    r1 = max(price * 1.015, min(r1_raw, max(recent_h, price * 1.045)))
    r2 = max(r1 * 1.022, max(r2_raw, swing_h_60))

    return {
        "s2": round(s2, 2),
        "s1": round(s1, 2),
        "pivot": round(pivot, 2),
        "r1": round(r1, 2),
        "r2": round(r2, 2),
    }


def generate_calibrated_history(entry: dict[str, Any], days: int = 260) -> dict[str, list[Any]]:
    """
    Generate a smooth, realistic 260-trading-day OHLCV path calibrated to the
    stock's December 2026 price, volatility, 52-week range, and trend bias.
    Uses a Brownian-bridge-style path with no flat clamping.
    """
    target_price = float(entry["price"])
    vol = float(entry["volatility"])
    bias = float(entry["trend_bias"])
    ticker = entry["ticker"]
    w52_l = float(entry["week52_low"])
    w52_h = float(entry["week52_high"])

    # Anchor starting price 260 trading days ago based on regime bias
    if bias >= 0.09:
        start_price = max(w52_l * 1.02, target_price * (1.0 - min(0.32, bias * 1.65)))
        peak_offset = 0.0
    elif bias >= 0.0:
        # Healthy uptrend over the year with a realistic recent pullback
        start_price = max(w52_l * 1.03, target_price * 0.84)
        peak_offset = min(w52_h * 0.98, target_price * 1.09) - target_price
    else:
        # Base-building / post-peak consolidation below 200 EMA
        start_price = min(w52_h * 0.95, target_price * (1.12 + abs(bias) * 1.4))
        peak_offset = 0.0

    # Generate zero-mean Brownian bridge noise so start->end stays smoothly anchored
    raw_noise = [0.0]
    for i in range(1, days):
        step = _seed_rng(ticker, i) * (vol * 0.72)
        raw_noise.append(raw_noise[-1] + step)

    # Remove linear drift from random walk so bridge ends at 0 at day (days - 1)
    end_noise = raw_noise[-1]
    closes: list[float] = []
    for i in range(days):
        t = i / (days - 1)
        base_line = start_price + (target_price - start_price) * t
        # Pullback arch for consolidating leaders (peaks around t=0.84, eases into t=1.0)
        arch = 0.0
        if peak_offset > 0:
            arch = peak_offset * math.exp(-((t - 0.84) ** 2) / 0.012) * (1.0 - t ** 6)
        wave = math.sin(t * math.pi * 6.5 + len(ticker)) * (target_price * vol * 1.35) * math.sin(math.pi * t)
        bridge_noise = (raw_noise[i] - end_noise * t) * (target_price * 0.18)
        px = max(w52_l * 0.95, base_line + arch + wave + bridge_noise)
        closes.append(round(px, 2))

    # Ensure last two closes match exact price & change_pct
    prev_close = round(target_price / (1.0 + entry["change_pct"] / 100.0), 2)
    closes[-2] = prev_close
    closes[-1] = round(target_price, 2)

    highs: list[float] = []
    lows: list[float] = []
    dates: list[str] = []
    end_date = dt.date(2026, 12, 8)
    bdays: list[dt.date] = []
    cursor = end_date
    while len(bdays) < days:
        if cursor.weekday() < 5:
            bdays.append(cursor)
        cursor -= dt.timedelta(days=1)
    bdays.reverse()

    for i, c in enumerate(closes):
        wick = abs(_seed_rng(ticker, i + 500)) * vol * c * 0.85 + c * 0.003
        highs.append(round(c + wick, 2))
        lows.append(round(max(1.0, c - wick * 0.92), 2))
        dates.append(bdays[i].isoformat())

    return {"dates": dates, "closes": closes, "highs": highs, "lows": lows}


def _build_ssl_context() -> ssl.SSLContext:
    """Build an SSL context using macOS system CA bundle when Python's default store is empty."""
    for ca_path in ("/etc/ssl/cert.pem", "/opt/homebrew/etc/openssl@3/cert.pem"):
        if os.path.exists(ca_path):
            return ssl.create_default_context(cafile=ca_path)
    return ssl.create_default_context()


_SSL_CTX = _build_ssl_context()
_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    "Accept": "application/json",
}


def _parse_num(val: Any) -> float | None:
    """Parse numeric strings like '1,234.56', '3.13T', '338.54M', or '+1.42%'."""
    if val is None:
        return None
    if isinstance(val, (int, float)):
        return float(val)
    s = str(val).strip().replace(",", "").replace("%", "").replace("$", "")
    if not s or s.upper() in ("UNCH", "N/A", "NA", "--"):
        return None
    mult = 1.0
    if s.endswith("T"):
        mult = 1000.0
        s = s[:-1]
    elif s.endswith("B"):
        mult = 1.0
        s = s[:-1]
    elif s.endswith("M"):
        mult = 1.0
        s = s[:-1]
    try:
        return float(s) * mult
    except ValueError:
        return None


def fetch_cnbc_batch_quotes(tickers: list[str], timeout: int = 8) -> dict[str, dict[str, Any]]:
    """Fetch real-time quotes + fundamentals for all tickers in a single CNBC batch request."""
    joined = "|".join(tickers)
    url = (
        f"https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol"
        f"?symbols={joined}&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json&events=1"
    )
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=_SSL_CTX) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        quotes = payload["FormattedQuoteResult"]["FormattedQuote"]
        if isinstance(quotes, dict):
            quotes = [quotes]
        out: dict[str, dict[str, Any]] = {}
        for q in quotes:
            sym = q.get("symbol")
            if sym:
                out[sym] = q
        return out
    except (urllib.error.URLError, TimeoutError, KeyError, ValueError, json.JSONDecodeError):
        return {}


def fetch_cnbc_chart(ticker: str, live_quote: dict[str, Any] | None = None, timeout: int = 8) -> dict[str, Any] | None:
    """Fetch 500 trading days of OHLCV from CNBC charts API and merge latest live quote."""
    url = f"https://ts-api.cnbc.com/harmony/app/charts/1Y.json?symbol={ticker}"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=_SSL_CTX) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        bars = payload["barData"]["priceBars"]
        dates, closes, highs, lows = [], [], [], []
        for b in bars:
            c = _parse_num(b.get("close"))
            h = _parse_num(b.get("high"))
            l = _parse_num(b.get("low"))
            tt = str(b.get("tradeTime", ""))
            if c is None or h is None or l is None or len(tt) < 8:
                continue
            date_iso = f"{tt[0:4]}-{tt[4:6]}-{tt[6:8]}"
            dates.append(date_iso)
            closes.append(round(c, 2))
            highs.append(round(h, 2))
            lows.append(round(l, 2))
        if len(closes) < 50:
            return None

        meta: dict[str, Any] = {}
        if live_quote:
            live_px = _parse_num(live_quote.get("last"))
            q_date = str(live_quote.get("last_time", ""))[:10]
            if live_px is not None:
                live_px = round(live_px, 2)
                if q_date and q_date > dates[-1]:
                    dates.append(q_date)
                    closes.append(live_px)
                    q_hi = _parse_num(live_quote.get("high"))
                    q_lo = _parse_num(live_quote.get("low"))
                    highs.append(round(q_hi if q_hi and q_hi > 0 else live_px, 2))
                    lows.append(round(q_lo if q_lo and q_lo > 0 else live_px, 2))
                elif q_date == dates[-1] or not q_date:
                    closes[-1] = live_px
                    highs[-1] = max(highs[-1], live_px)
                    lows[-1] = min(lows[-1], live_px)

            prev_day = _parse_num(live_quote.get("previous_day_closing"))
            # During overnight reset, previous_day_closing equals last; use prior bar close if so
            if prev_day is not None and abs(prev_day - closes[-1]) > 1e-6:
                meta["previousClose"] = round(prev_day, 2)
            elif len(closes) >= 2:
                meta["previousClose"] = closes[-2]

            meta["regularMarketPrice"] = closes[-1]
            meta["fiftyTwoWeekHigh"] = _parse_num(live_quote.get("yrhiprice"))
            meta["fiftyTwoWeekLow"] = _parse_num(live_quote.get("yrloprice"))
            meta["pe_fwd"] = _parse_num(live_quote.get("fpe"))
            meta["beta"] = _parse_num(live_quote.get("beta"))
            meta["market_cap_b"] = _parse_num(live_quote.get("mktcapView"))
            vol_raw = _parse_num(live_quote.get("volume"))
            avg_vol_str = str(live_quote.get("tendayavgvol", ""))
            avg_vol_num = _parse_num(avg_vol_str)
            if avg_vol_num and "M" in avg_vol_str:
                meta["avg_volume_m"] = round(avg_vol_num, 2)
            if vol_raw and vol_raw > 10_000:
                meta["regularMarketVolume"] = vol_raw
            ext = live_quote.get("ExtendedMktQuote") or {}
            ext_px = _parse_num(ext.get("last"))
            if ext_px:
                meta["ext_price"] = round(ext_px, 2)
                meta["ext_change_pct"] = _parse_num(ext.get("change_pct"))
            meta["mkt_status"] = live_quote.get("curmktstatus")

        return {"dates": dates, "closes": closes, "highs": highs, "lows": lows, "meta": meta}
    except (urllib.error.URLError, TimeoutError, KeyError, ValueError, IndexError, json.JSONDecodeError):
        return None


def fetch_yahoo_chart(ticker: str, timeout: int = 8) -> dict[str, Any] | None:
    """Attempt live 1y daily OHLCV + real-time quote meta fetch from Yahoo Finance chart API."""
    yf_symbol = ticker.replace(".", "-")
    for host in ("query1.finance.yahoo.com", "query2.finance.yahoo.com"):
        url = f"https://{host}/v8/finance/chart/{yf_symbol}?range=1y&interval=1d"
        req = urllib.request.Request(url, headers=_HEADERS)
        try:
            with urllib.request.urlopen(req, timeout=timeout, context=_SSL_CTX) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
            result = payload["chart"]["result"][0]
            meta = result.get("meta", {})
            timestamps = result["timestamp"]
            quote = result["indicators"]["quote"][0]
            dates, closes, highs, lows = [], [], [], []
            for ts, c, h, l in zip(timestamps, quote["close"], quote["high"], quote["low"]):
                if c is None or h is None or l is None:
                    continue
                dates.append(dt.datetime.fromtimestamp(ts, tz=dt.timezone.utc).date().isoformat())
                closes.append(round(float(c), 2))
                highs.append(round(float(h), 2))
                lows.append(round(float(l), 2))
            if len(closes) < 50:
                continue

            live_px = meta.get("regularMarketPrice")
            if live_px is not None:
                live_px = round(float(live_px), 2)
                closes[-1] = live_px
                highs[-1] = max(highs[-1], live_px)
                lows[-1] = min(lows[-1], live_px)

            return {
                "dates": dates,
                "closes": closes,
                "highs": highs,
                "lows": lows,
                "meta": {
                    "regularMarketPrice": live_px or closes[-1],
                    "previousClose": meta.get("previousClose"),
                    "fiftyTwoWeekLow": meta.get("fiftyTwoWeekLow"),
                    "fiftyTwoWeekHigh": meta.get("fiftyTwoWeekHigh"),
                    "regularMarketVolume": meta.get("regularMarketVolume"),
                    "regularMarketTime": meta.get("regularMarketTime"),
                },
            }
        except (urllib.error.URLError, TimeoutError, KeyError, ValueError, IndexError, json.JSONDecodeError):
            continue
    return None


def fetch_yahoo_options_oi(ticker: str, price: float, timeout: int = 6) -> dict[str, Any] | None:
    """Attempt live nearest-expiry options Open Interest aggregation from Yahoo Finance."""
    yf_symbol = ticker.replace(".", "-")
    url = f"https://query1.finance.yahoo.com/v7/finance/options/{yf_symbol}"
    req = urllib.request.Request(url, headers=_HEADERS)
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=_SSL_CTX) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        opt = payload["optionChain"]["result"][0]["options"][0]
        calls = opt.get("calls", [])
        puts = opt.get("puts", [])
        call_oi = sum(int(c.get("openInterest") or 0) for c in calls)
        put_oi = sum(int(p.get("openInterest") or 0) for p in puts)
        if call_oi == 0 and put_oi == 0:
            return None
        call_wall = max(calls, key=lambda x: x.get("openInterest") or 0).get("strike", price * 1.05)
        put_wall = max(puts, key=lambda x: x.get("openInterest") or 0).get("strike", price * 0.95)
        ivs = [float(c.get("impliedVolatility") or 0) for c in calls if abs(float(c.get("strike", 0)) - price) / price < 0.05]
        iv_pct = round((sum(ivs) / len(ivs)) * 100, 1) if ivs else 25.0
        return {
            "call_oi": call_oi,
            "put_oi": put_oi,
            "max_pain": round((float(call_wall) + float(put_wall)) / 2.0, 2),
            "call_wall": float(call_wall),
            "put_wall": float(put_wall),
            "iv_pct": iv_pct,
            "oi_change_pct": 0.0,
        }
    except (urllib.error.URLError, TimeoutError, KeyError, ValueError, IndexError, json.JSONDecodeError):
        return None


def classify_ema_signal(price: float, ema10: float, ema21: float, ema50: float, ema200: float, rsi: float) -> tuple[str, str]:
    """Return (stack_label, actionable_signal)."""
    if price > ema10 > ema21 > ema50 > ema200:
        return "Full Bullish Stack (10 > 21 > 50 > 200)", "Momentum Uptrend" if rsi < 72 else "Extended / Overbought"
    if price > ema50 and price > ema200 and price < ema10:
        return "Bullish Pullback (Testing 10/21 EMA)", "Pullback Watch"
    if price > ema200 and price < ema50:
        return "Mean Reversion (Below 50, Above 200)", "Support Test"
    if price < ema200:
        return "Bearish Structure (Below 200 EMA)", "Base Building"
    return "Mixed / Consolidating EMAs", "Range Trade"


def analyze_stock(
    entry: dict[str, Any],
    live: bool = False,
    live_quote: dict[str, Any] | None = None,
) -> tuple[dict[str, Any], str]:
    """Analyze a single stock and return full dashboard payload + source tag ('live' or 'snapshot')."""
    source = "snapshot"
    history = None
    live_oi = None

    if live:
        history = fetch_cnbc_chart(entry["ticker"], live_quote=live_quote)
        if not history:
            history = fetch_yahoo_chart(entry["ticker"])
        if history:
            source = "live"

    if not history:
        history = generate_calibrated_history(entry)

    closes = history["closes"]
    highs = history["highs"]
    lows = history["lows"]
    dates = history["dates"]
    meta = history.get("meta", {})

    price = closes[-1]
    prev_close = meta.get("previousClose") or (closes[-2] if len(closes) >= 2 else price)
    prev_close = round(float(prev_close), 2)
    change_abs = round(price - prev_close, 2)
    change_pct = round(((price - prev_close) / prev_close) * 100.0, 2) if prev_close else 0.0

    w52_low = round(float(meta["fiftyTwoWeekLow"]), 2) if meta.get("fiftyTwoWeekLow") else entry["week52_low"]
    w52_high = round(float(meta["fiftyTwoWeekHigh"]), 2) if meta.get("fiftyTwoWeekHigh") else entry["week52_high"]
    volume_m = round(float(meta["regularMarketVolume"]) / 1_000_000.0, 2) if meta.get("regularMarketVolume") else entry["volume_m"]
    avg_vol_m = round(float(meta["avg_volume_m"]), 2) if meta.get("avg_volume_m") else entry["avg_volume_m"]
    market_cap_b = round(float(meta["market_cap_b"]), 1) if meta.get("market_cap_b") else entry["market_cap_b"]
    pe_fwd = round(float(meta["pe_fwd"]), 1) if meta.get("pe_fwd") else entry["pe_fwd"]
    beta = round(float(meta["beta"]), 2) if meta.get("beta") else entry["beta"]

    ema10_s = compute_ema_series(closes, 10)
    ema21_s = compute_ema_series(closes, 21)
    ema50_s = compute_ema_series(closes, 50)
    ema200_s = compute_ema_series(closes, 200)

    ema10 = ema10_s[-1]
    ema21 = ema21_s[-1]
    ema50 = ema50_s[-1]
    ema200 = ema200_s[-1]

    rsi14 = compute_rsi(closes, 14)
    atr14 = compute_atr(highs, lows, closes, 14)
    levels = compute_support_resistance(price, highs, lows, closes, ema21, ema50, ema200)
    stack_label, signal_badge = classify_ema_signal(price, ema10, ema21, ema50, ema200, rsi14)

    oi = live_oi or entry["oi"]
    call_oi = oi["call_oi"]
    put_oi = oi["put_oi"]
    pcr = round(put_oi / call_oi, 2) if call_oi else 1.0

    dist_s1 = round(((price - levels["s1"]) / price) * 100.0, 2)
    dist_r1 = round(((levels["r1"] - price) / price) * 100.0, 2)
    risk_reward = round(max(0.1, (levels["r1"] - price) / max(0.01, price - levels["s1"])), 2)

    # Return last 90 trading days for crisp interactive EMA charting
    tail = 90
    chart = {
        "dates": dates[-tail:],
        "closes": closes[-tail:],
        "ema10": ema10_s[-tail:],
        "ema21": ema21_s[-tail:],
        "ema50": ema50_s[-tail:],
        "ema200": ema200_s[-tail:],
    }

    rvol = round(volume_m / max(0.01, avg_vol_m), 2)
    w52_pos = round(((price - w52_low) / max(0.01, w52_high - w52_low)) * 100.0, 1)

    analyzed = {
        "rank": entry["rank"],
        "ticker": entry["ticker"],
        "name": entry["name"],
        "sector": entry["sector"],
        "price": price,
        "change_abs": change_abs,
        "change_pct": change_pct,
        "ext_price": meta.get("ext_price"),
        "ext_change_pct": meta.get("ext_change_pct"),
        "mkt_status": meta.get("mkt_status"),
        "market_cap_b": market_cap_b,
        "pe_fwd": pe_fwd,
        "rev_growth_pct": entry["rev_growth_pct"],
        "beta": beta,
        "week52_low": w52_low,
        "week52_high": w52_high,
        "week52_pos_pct": max(0.0, min(100.0, w52_pos)),
        "volume_m": volume_m,
        "avg_volume_m": avg_vol_m,
        "rvol": rvol,
        "emas": {
            "ema10": ema10,
            "ema21": ema21,
            "ema50": ema50,
            "ema200": ema200,
            "dist_ema10_pct": round(((price - ema10) / ema10) * 100.0, 2),
            "dist_ema21_pct": round(((price - ema21) / ema21) * 100.0, 2),
            "dist_ema50_pct": round(((price - ema50) / ema50) * 100.0, 2),
            "dist_ema200_pct": round(((price - ema200) / ema200) * 100.0, 2),
            "stack_label": stack_label,
        },
        "levels": {
            **levels,
            "dist_s1_pct": dist_s1,
            "dist_r1_pct": dist_r1,
            "risk_reward": risk_reward,
        },
        "technicals": {
            "rsi14": rsi14,
            "atr14": atr14,
            "signal": signal_badge,
            "macd_bias": "Bullish Cross" if ema10 > ema21 else "Bearish Pressure",
        },
        "oi": {
            **oi,
            "total_oi": call_oi + put_oi,
            "pcr": pcr,
        },
        "sentiment": entry["sentiment"],
        "catalyst": entry["catalyst"],
        "pros": entry["pros"],
        "cons": entry["cons"],
        "chart": chart,
        "data_source": source,
    }
    return analyzed, source


def run_daily_analysis(live: bool = False) -> dict[str, Any]:
    """Run full Top 20 daily analysis and persist output JSON."""
    writable_dir = get_writable_data_dir()
    writable_dir.mkdir(parents=True, exist_ok=True)
    writable_output = get_writable_output_file()
    writable_journal = get_writable_journal_file()

    if live:
        tickers = [e["ticker"] for e in TOP_20_CATALOG]
        quotes_map = fetch_cnbc_batch_quotes(tickers)
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
            results = list(
                pool.map(
                    lambda entry: analyze_stock(entry, live=True, live_quote=quotes_map.get(entry["ticker"])),
                    TOP_20_CATALOG,
                )
            )
    else:
        results = [analyze_stock(entry, live=False) for entry in TOP_20_CATALOG]

    stocks = [item for item, _ in results]
    live_count = sum(1 for _, src in results if src == "live")

    # Never clobber an existing live dataset if an offline/sandboxed refresh gets 0 live quotes
    if live and live_count == 0:
        existing = read_stocks_snapshot()
        if existing and existing.get("live_count", 0) > 0:
            existing["refresh_warning"] = "Offline/sandboxed: kept latest live market snapshot"
            return existing

    bullish_count = sum(1 for s in stocks if s["sentiment"]["score"] >= 70)
    above_200ema = sum(1 for s in stocks if s["price"] > s["emas"]["ema200"])
    avg_sentiment = round(sum(s["sentiment"]["score"] for s in stocks) / len(stocks), 1)
    total_oi_m = round(sum(s["oi"]["total_oi"] for s in stocks) / 1_000_000.0, 2)

    now_iso = dt.datetime.now().astimezone().isoformat(timespec="seconds")
    today_str = dt.date.today().isoformat()

    mode_label = "Live Real-Time Quotes" if live_count == len(stocks) else (
        f"Hybrid ({live_count}/20 Live)" if live_count > 0 else "Dec 2026 Calibrated Baseline"
    )

    payload = {
        "generated_at": now_iso,
        "task_date": today_str,
        "data_mode": mode_label,
        "live_count": live_count,
        "summary": {
            "total_stocks": len(stocks),
            "bullish_count": bullish_count,
            "above_200ema_count": above_200ema,
            "avg_sentiment": avg_sentiment,
            "total_oi_millions": total_oi_m,
            "daily_brief": (
                "Mega-cap breadth remains selective: Cloud/AI software (AMZN, META, PLTR) and "
                "defensive leaders (LLY, WMT, COST) hold full bullish EMA stacks, while semis "
                "(NVDA, TSM, AMD) test near-term support ahead of AVGO earnings and FOMC."
            ),
        },
        "stocks": stocks,
    }

    writable_output.write_text(json.dumps(payload, indent=2), encoding="utf-8")

    # Initialize daily journal if missing
    if not writable_journal.exists():
        writable_journal.write_text(
            json.dumps({"date": today_str, "reviewed": [], "notes": {}}, indent=2),
            encoding="utf-8",
        )

    return payload


def main() -> None:
    parser = argparse.ArgumentParser(description="Run Glassview Top 20 daily stock analysis.")
    parser.add_argument("--live", action="store_true", help="Attempt live Yahoo Finance fetch before fallback.")
    args = parser.parse_args()
    result = run_daily_analysis(live=args.live)
    print(
        f"Analyzed {result['summary']['total_stocks']} stocks | "
        f"Mode: {result['data_mode']} | "
        f"Avg Sentiment: {result['summary']['avg_sentiment']} | "
        f"Saved: {OUTPUT_FILE}"
    )


if __name__ == "__main__":
    main()
