#!/usr/bin/env python3
"""
Glassview Momentum Stocks — Multi-Cap Catalyst, Sector Strength & Hold-Level Analyzer.

Tracks Small, Mid, and Large Cap stocks moving >= +2% or <= -2% on active catalysts
(Earnings, Merger / M&A, News / Event, Analyst Upgrades & Downgrades), compares each
mover against its Sector ETF strength, and provides GEX levels or Previous Hold
Support/Resistance levels when GEX data is unavailable.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import datetime as dt
import json
from pathlib import Path
from typing import Any

from daily_analyzer import (
    _parse_num,
    analyze_stock,
    fetch_cnbc_batch_quotes,
    fetch_cnbc_chart,
    fetch_yahoo_chart,
    generate_calibrated_history,
    get_writable_data_dir,
)

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
MOMENTUM_OUTPUT_FILE = DATA_DIR / "momentum_data.json"

SECTOR_BENCHMARKS: dict[str, dict[str, Any]] = {
    "AI & Semis": {"etf": "SMH", "name": "VanEck Semiconductor ETF", "baseline_change_pct": 0.45},
    "Cloud & Software": {"etf": "XLK", "name": "Technology Select Sector SPDR", "baseline_change_pct": 0.32},
    "Comm & AdTech": {"etf": "XLC", "name": "Comm Services Select SPDR", "baseline_change_pct": 0.28},
    "Healthcare & Biotech": {"etf": "XBI", "name": "SPDR S&P Biotech ETF", "baseline_change_pct": -0.40},
    "Healthcare Managed": {"etf": "XLV", "name": "Health Care Select SPDR", "baseline_change_pct": -0.18},
    "Consumer & Retail": {"etf": "XLY", "name": "Consumer Discretionary SPDR", "baseline_change_pct": 0.22},
    "Industrials & Space": {"etf": "XLI", "name": "Industrial Select Sector SPDR", "baseline_change_pct": 0.55},
    "Energy & Power": {"etf": "XLE", "name": "Energy Select Sector SPDR", "baseline_change_pct": 0.38},
}

MOMENTUM_CATALOG: list[dict[str, Any]] = [
    {
        "rank": 1,
        "ticker": "AVGO",
        "name": "Broadcom Inc.",
        "sector": "AI & Semis",
        "catalyst_type": "Earnings",
        "catalyst_bias": "Positive",
        "gex_available": True,
        "price": 234.80,
        "change_pct": 4.85,
        "market_cap_b": 1095.0,
        "pe_fwd": 31.4,
        "rev_growth_pct": 38.2,
        "beta": 1.42,
        "week52_low": 138.10,
        "week52_high": 251.88,
        "trend_bias": 0.14,
        "volatility": 0.025,
        "volume_m": 38.4,
        "avg_volume_m": 24.6,
        "oi": {"call_oi": 640000, "put_oi": 410000, "max_pain": 230.0, "call_wall": 245.0, "put_wall": 220.0, "iv_pct": 48.2, "oi_change_pct": 18.4},
        "sentiment": {"score": 84, "label": "Bullish", "analyst_buy": 38, "analyst_hold": 4, "analyst_sell": 0, "target_price": 265.0, "flow_bias": "Call Sweep & Positive GEX"},
        "catalyst": {
            "headline": "Q4 AI custom XPU revenue beat & hyperscaler 2027 rack outlook",
            "next_event": "Earnings Call Follow-Through",
            "days_to_event": 2,
            "drivers": [
                "Custom AI accelerator shipments tracking ahead of consensus",
                "VMware infrastructure software recurring margin expansion",
                "Elevated RVOL (1.56x) confirming institutional accumulation",
            ],
        },
        "pros": [
            "Clear +4.85% post-earnings leadership outperforming SMH (+0.45%)",
            "Positive gamma call wall at $245 pulls spot higher on pullbacks",
            "Strong institutional volume confirmation above 21-day EMA",
        ],
        "cons": [
            "Extended short-term RSI raises gap-fill retest risk toward $225",
            "Customer concentration among top-3 hyperscalers remains key watch",
            "Elevated post-earnings IV crush can stall breakout momentum",
        ],
    },
    {
        "rank": 2,
        "ticker": "ORCL",
        "name": "Oracle Corp.",
        "sector": "Cloud & Software",
        "catalyst_type": "Earnings",
        "catalyst_bias": "Negative",
        "gex_available": True,
        "price": 171.20,
        "change_pct": -5.40,
        "market_cap_b": 476.0,
        "pe_fwd": 24.8,
        "rev_growth_pct": 11.4,
        "beta": 1.15,
        "week52_low": 121.50,
        "week52_high": 198.31,
        "trend_bias": -0.04,
        "volatility": 0.024,
        "volume_m": 26.8,
        "avg_volume_m": 11.2,
        "oi": {"call_oi": 310000, "put_oi": 365000, "max_pain": 175.0, "call_wall": 185.0, "put_wall": 165.0, "iv_pct": 39.5, "oi_change_pct": 21.0},
        "sentiment": {"score": 44, "label": "Bearish Catalyst", "analyst_buy": 20, "analyst_hold": 13, "analyst_sell": 3, "target_price": 188.0, "flow_bias": "Put Hedging / Negative GEX"},
        "catalyst": {
            "headline": "Cloud margin compression & elevated AI data-center capex guidance",
            "next_event": "Post-Earnings Analyst Revisions",
            "days_to_event": 3,
            "drivers": [
                "OCI capex step-up pressured near-term free cash flow",
                "Slight FX headwind weighed on quarterly EPS beat",
                "Negative relative strength (-5.72% vs XLK) triggered de-risking",
            ],
        },
        "pros": [
            "Remaining performance obligations (RPO) backlog stays elevated",
            "Put wall at $165 acts as near-term dealer support shelf",
            "Oversold gap often attracts dip buyers near 50/200 EMA band",
        ],
        "cons": [
            "Heavy negative catalyst (-5.4%) broke short-term 10/21 EMA trend",
            "Rising capex intensity weighs on valuation multiple",
            "Negative dealer gamma below $175 amplifies intraday downside swings",
        ],
    },
    {
        "rank": 3,
        "ticker": "MRVL",
        "name": "Marvell Technology",
        "sector": "AI & Semis",
        "catalyst_type": "Analyst Upgrade",
        "catalyst_bias": "Positive",
        "gex_available": True,
        "price": 114.60,
        "change_pct": 6.15,
        "market_cap_b": 99.2,
        "pe_fwd": 33.8,
        "rev_growth_pct": 27.5,
        "beta": 1.62,
        "week52_low": 62.40,
        "week52_high": 127.48,
        "trend_bias": 0.12,
        "volatility": 0.028,
        "volume_m": 29.5,
        "avg_volume_m": 16.4,
        "oi": {"call_oi": 420000, "put_oi": 235000, "max_pain": 110.0, "call_wall": 120.0, "put_wall": 105.0, "iv_pct": 46.1, "oi_change_pct": 14.8},
        "sentiment": {"score": 82, "label": "Bullish", "analyst_buy": 31, "analyst_hold": 4, "analyst_sell": 0, "target_price": 135.0, "flow_bias": "Upside Call Spreads"},
        "catalyst": {
            "headline": "Wall Street upgrade to Overweight on 1.6T optical & custom ASIC share",
            "next_event": "Investor Tech Briefing",
            "days_to_event": 9,
            "drivers": [
                "Target raised on 2027 hyperscaler custom silicon volume",
                "800G/1.6T PAM4 optical DSP attach rate accelerating",
                "Outperforming SMH by +5.70% on heavy institutional volume",
            ],
        },
        "pros": [
            "Strong analyst upgrade catalyst with +6.15% relative strength burst",
            "Clear GEX call wall target overhead at $120",
            "Dual growth engines in custom ASICs and optical networking",
        ],
        "cons": [
            "Rich 34x forward multiple sensitive to hyperscaler capex pauses",
            "Legacy carrier & enterprise networking remains lumpy",
            "High beta (1.62) increases pullback volatility on red tape days",
        ],
    },
    {
        "rank": 4,
        "ticker": "CRM",
        "name": "Salesforce Inc.",
        "sector": "Cloud & Software",
        "catalyst_type": "Merger / M&A",
        "catalyst_bias": "Negative",
        "gex_available": True,
        "price": 318.40,
        "change_pct": -3.65,
        "market_cap_b": 304.0,
        "pe_fwd": 26.2,
        "rev_growth_pct": 9.1,
        "beta": 1.18,
        "week52_low": 236.00,
        "week52_high": 369.00,
        "trend_bias": -0.02,
        "volatility": 0.021,
        "volume_m": 12.1,
        "avg_volume_m": 6.8,
        "oi": {"call_oi": 195000, "put_oi": 225000, "max_pain": 325.0, "call_wall": 340.0, "put_wall": 310.0, "iv_pct": 31.8, "oi_change_pct": 12.4},
        "sentiment": {"score": 48, "label": "Cautious", "analyst_buy": 28, "analyst_hold": 14, "analyst_sell": 2, "target_price": 350.0, "flow_bias": "Defensive Put Spreads"},
        "catalyst": {
            "headline": "Reported multi-billion enterprise data M&A talks spark margin concerns",
            "next_event": "Board / Deal Confirmation Watch",
            "days_to_event": 5,
            "drivers": [
                "Investors wary of large-scale M&A interrupting operating margin discipline",
                "Underperforming XLK (-3.97% relative strength) on deal rumor volume",
                "Watching $310 put wall as key institutional defense level",
            ],
        },
        "pros": [
            "Agentforce enterprise adoption pipeline continues expanding",
            "Deal rumors can reverse sharply if management walks away",
            "Strong free cash flow funds buybacks if M&A is ruled out",
        ],
        "cons": [
            "Acquirer overhang typically weighs on software multiples short term",
            "Broke below 21-day EMA on elevated distribution volume",
            "Integration risk could distract from organic AI monetization",
        ],
    },
    {
        "rank": 5,
        "ticker": "UNH",
        "name": "UnitedHealth Group",
        "sector": "Healthcare Managed",
        "catalyst_type": "News / Event",
        "catalyst_bias": "Negative",
        "gex_available": True,
        "price": 512.30,
        "change_pct": -4.25,
        "market_cap_b": 471.0,
        "pe_fwd": 17.6,
        "rev_growth_pct": 7.8,
        "beta": 0.68,
        "week52_low": 445.00,
        "week52_high": 630.73,
        "trend_bias": -0.05,
        "volatility": 0.019,
        "volume_m": 9.8,
        "avg_volume_m": 4.5,
        "oi": {"call_oi": 142000, "put_oi": 198000, "max_pain": 525.0, "call_wall": 540.0, "put_wall": 500.0, "iv_pct": 29.4, "oi_change_pct": 16.5},
        "sentiment": {"score": 41, "label": "Bearish Catalyst", "analyst_buy": 19, "analyst_hold": 7, "analyst_sell": 2, "target_price": 585.0, "flow_bias": "Downside Put Volume"},
        "catalyst": {
            "headline": "PBM legislative reform & Medicare Advantage medical-loss headlines",
            "next_event": "Policy / Regulatory Update",
            "days_to_event": 6,
            "drivers": [
                "Bipartisan PBM transparency bill headlines hit managed care",
                "Lagging XLV (-4.07% relative strength) on >2x average volume",
                "Testing psychological $500 put wall & prior swing support",
            ],
        },
        "pros": [
            "Valuation compressed to ~17.6x forward P/E vs historical 20x+",
            "Optum Health diversification cushions standalone insurance volatility",
            "Strong $500 dealer put wall support nearby",
        ],
        "cons": [
            "Headline regulatory risk tends to linger across multiple sessions",
            "Trading below 50-day and 200-day EMAs in negative trend",
            "Medical cost trend uncertainty caps near-term institutional buying",
        ],
    },
    {
        "rank": 6,
        "ticker": "APP",
        "name": "AppLovin Corp.",
        "sector": "Comm & AdTech",
        "catalyst_type": "Analyst Upgrade",
        "catalyst_bias": "Positive",
        "gex_available": True,
        "price": 362.50,
        "change_pct": 5.30,
        "market_cap_b": 122.0,
        "pe_fwd": 41.2,
        "rev_growth_pct": 42.0,
        "beta": 1.85,
        "week52_low": 98.40,
        "week52_high": 417.64,
        "trend_bias": 0.15,
        "volatility": 0.032,
        "volume_m": 11.4,
        "avg_volume_m": 7.2,
        "oi": {"call_oi": 248000, "put_oi": 152000, "max_pain": 350.0, "call_wall": 380.0, "put_wall": 340.0, "iv_pct": 58.6, "oi_change_pct": 15.2},
        "sentiment": {"score": 81, "label": "Bullish", "analyst_buy": 21, "analyst_hold": 5, "analyst_sell": 1, "target_price": 415.0, "flow_bias": "Momentum Call Buying"},
        "catalyst": {
            "headline": "Brokerage upgrade & $415 PT hike on AXON e-commerce ad scale",
            "next_event": "Q4 Ad Spend Channel Check",
            "days_to_event": 14,
            "drivers": [
                "Self-serve web advertiser onboarding outpacing prior expectations",
                "Software EBITDA margins holding above 75%",
                "Outperforming XLC (+5.02% relative strength) on breakout move",
            ],
        },
        "pros": [
            "High relative strength leader vs XLC and broader tech",
            "Clean positive GEX shelf above $350 with $380 call wall magnet",
            "E-commerce vertical unlocks TAM far beyond mobile gaming",
        ],
        "cons": [
            "High volatility (IV ~58%) produces sharp 6-8% intraday swings",
            "Premium multiple leaves zero room for ad-spend deceleration",
            "Short-report headline sensitivity remains elevated",
        ],
    },
    {
        "rank": 7,
        "ticker": "ALAB",
        "name": "Astera Labs Inc.",
        "sector": "AI & Semis",
        "catalyst_type": "Earnings",
        "catalyst_bias": "Positive",
        "gex_available": True,
        "price": 126.40,
        "change_pct": 7.40,
        "market_cap_b": 19.8,
        "pe_fwd": 54.0,
        "rev_growth_pct": 88.0,
        "beta": 1.95,
        "week52_low": 41.20,
        "week52_high": 147.39,
        "trend_bias": 0.14,
        "volatility": 0.036,
        "volume_m": 10.6,
        "avg_volume_m": 5.4,
        "oi": {"call_oi": 118000, "put_oi": 64000, "max_pain": 120.0, "call_wall": 135.0, "put_wall": 115.0, "iv_pct": 66.0, "oi_change_pct": 22.5},
        "sentiment": {"score": 83, "label": "Bullish", "analyst_buy": 16, "analyst_hold": 2, "analyst_sell": 0, "target_price": 148.0, "flow_bias": "High-Beta Call Flow"},
        "catalyst": {
            "headline": "Scorpio smart switch ramp & raised AI rack connectivity outlook",
            "next_event": "Hyperscaler Production Ramp",
            "days_to_event": 12,
            "drivers": [
                "PCIe Gen 6 retimer & Scorpio fabric switches expanding dollar content/GPU",
                "Volume surging ~2x average on +7.40% breakout",
                "Beating SMH by +6.95% as top AI connectivity momentum play",
            ],
        },
        "pros": [
            "Strongest AI interconnect growth profile in mid/large-cap semis",
            "Positive GEX structure above $120 with call wall at $135",
            "Broadening customer base across GPU and custom ASIC clusters",
        ],
        "cons": [
            "Rich valuation (>50x forward P/E) amplifies market-wide risk-off moves",
            "High ATR demands disciplined position sizing",
            "Potential secondary supply from insider/early lockup tranches",
        ],
    },
    {
        "rank": 8,
        "ticker": "HIMS",
        "name": "Hims & Hers Health",
        "sector": "Healthcare & Biotech",
        "catalyst_type": "News / Event",
        "catalyst_bias": "Negative",
        "gex_available": False,
        "price": 27.85,
        "change_pct": -6.80,
        "market_cap_b": 6.1,
        "pe_fwd": 31.5,
        "rev_growth_pct": 54.0,
        "beta": 1.88,
        "week52_low": 13.40,
        "week52_high": 35.02,
        "trend_bias": -0.03,
        "volatility": 0.038,
        "volume_m": 24.2,
        "avg_volume_m": 12.0,
        "oi": {"call_oi": 0, "put_oi": 0, "max_pain": 0.0, "call_wall": 0.0, "put_wall": 0.0, "iv_pct": 72.4, "oi_change_pct": 0.0},
        "sentiment": {"score": 45, "label": "Bearish Catalyst", "analyst_buy": 8, "analyst_hold": 7, "analyst_sell": 3, "target_price": 30.0, "flow_bias": "No GEX · Prev Hold Levels"},
        "catalyst": {
            "headline": "FDA shortage list & compounding litigation headline weighs on GLP-1 mix",
            "next_event": "FDA Regulatory Clarification",
            "days_to_event": 8,
            "drivers": [
                "GLP-1 compounding policy uncertainty drove -6.80% selloff",
                "Underperforming XBI (-6.40% relative strength) on 2x volume",
                "GEX unavailable/unreliable; watching prior swing hold shelves",
            ],
        },
        "pros": [
            "Core dermatology, sexual health & mental health business remains profitable",
            "Prior multi-week hold shelf near $25.50-$26.20 attracted buyers before",
            "Strong subscriber retention (>85%) outside weight-loss headlines",
        ],
        "cons": [
            "Binary FDA & pharma litigation risk creates headline gaps",
            "Lost 21-day EMA momentum support on high sell volume",
            "Elevated short interest increases squeeze/flush swings",
        ],
    },
    {
        "rank": 9,
        "ticker": "RDDT",
        "name": "Reddit Inc.",
        "sector": "Comm & AdTech",
        "catalyst_type": "Analyst Upgrade",
        "catalyst_bias": "Positive",
        "gex_available": True,
        "price": 158.90,
        "change_pct": 4.95,
        "market_cap_b": 27.6,
        "pe_fwd": 58.2,
        "rev_growth_pct": 59.0,
        "beta": 1.72,
        "week52_low": 47.00,
        "week52_high": 177.20,
        "trend_bias": 0.13,
        "volatility": 0.034,
        "volume_m": 7.9,
        "avg_volume_m": 4.8,
        "oi": {"call_oi": 136000, "put_oi": 78000, "max_pain": 152.5, "call_wall": 170.0, "put_wall": 145.0, "iv_pct": 61.5, "oi_change_pct": 14.2},
        "sentiment": {"score": 79, "label": "Bullish", "analyst_buy": 17, "analyst_hold": 5, "analyst_sell": 1, "target_price": 180.0, "flow_bias": "Call Accumulation"},
        "catalyst": {
            "headline": "Upgrade to Buy on international DAU growth & high-margin AI search monetization",
            "next_event": "Ad Platform Product Rollout",
            "days_to_event": 15,
            "drivers": [
                "Machine translation driving rapid non-English user growth",
                "Dynamic product ads gaining traction with performance marketers",
                "Outperforming XLC by +4.67% on constructive pullback bounce",
            ],
        },
        "pros": [
            "Unique human-conversation corpus monetized via both ads and AI licensing",
            "Reclaimed 10/21 EMA cluster with $170 GEX call wall overhead",
            "Operating leverage accelerating rapidly as revenue scales",
        ],
        "cons": [
            "Dependent on Google search referral traffic stability",
            "Rich valuation sensitive to ad-market seasonality",
            "High volatility produces wide daily ranges",
        ],
    },
    {
        "rank": 10,
        "ticker": "GTLB",
        "name": "GitLab Inc.",
        "sector": "Cloud & Software",
        "catalyst_type": "Merger / M&A",
        "catalyst_bias": "Positive",
        "gex_available": False,
        "price": 66.80,
        "change_pct": 6.40,
        "market_cap_b": 10.6,
        "pe_fwd": 68.0,
        "rev_growth_pct": 29.4,
        "beta": 1.48,
        "week52_low": 41.80,
        "week52_high": 74.18,
        "trend_bias": 0.10,
        "volatility": 0.031,
        "volume_m": 8.2,
        "avg_volume_m": 3.4,
        "oi": {"call_oi": 0, "put_oi": 0, "max_pain": 0.0, "call_wall": 0.0, "put_wall": 0.0, "iv_pct": 54.0, "oi_change_pct": 0.0},
        "sentiment": {"score": 75, "label": "Bullish", "analyst_buy": 21, "analyst_hold": 6, "analyst_sell": 0, "target_price": 75.0, "flow_bias": "No GEX · Prev Hold Levels"},
        "catalyst": {
            "headline": "Renewed strategic acquisition interest & enterprise Duo AI tier uptake",
            "next_event": "Strategic M&A / Board Watch",
            "days_to_event": 10,
            "drivers": [
                "Reports of renewed cloud-vendor M&A interest sparked +6.40% rally",
                "Outperforming XLK (+6.08% relative strength) on 2.4x volume",
                "Using previous hold resistance shelves near $69-$72 as upside targets",
            ],
        },
        "pros": [
            "Dual-engine upside: M&A takeout premium + standalone DevSecOps growth",
            "Clean breakout above prior multi-month consolidation hold zone",
            "Strong net dollar retention among Ultimate-tier customers",
        ],
        "cons": [
            "Deal rumors can unwind quickly if no formal offer emerges",
            "Intense competition from GitHub Copilot & Atlassian",
            "High multiple limits downside cushion without M&A bid",
        ],
    },
    {
        "rank": 11,
        "ticker": "CHWY",
        "name": "Chewy Inc.",
        "sector": "Consumer & Retail",
        "catalyst_type": "Earnings",
        "catalyst_bias": "Negative",
        "gex_available": False,
        "price": 32.15,
        "change_pct": -4.10,
        "market_cap_b": 13.4,
        "pe_fwd": 26.5,
        "rev_growth_pct": 6.4,
        "beta": 1.35,
        "week52_low": 15.10,
        "week52_high": 39.10,
        "trend_bias": -0.01,
        "volatility": 0.029,
        "volume_m": 11.7,
        "avg_volume_m": 6.3,
        "oi": {"call_oi": 0, "put_oi": 0, "max_pain": 0.0, "call_wall": 0.0, "put_wall": 0.0, "iv_pct": 49.5, "oi_change_pct": 0.0},
        "sentiment": {"score": 47, "label": "Cautious", "analyst_buy": 16, "analyst_hold": 9, "analyst_sell": 2, "target_price": 36.0, "flow_bias": "No GEX · Prev Hold Levels"},
        "catalyst": {
            "headline": "Q3 net-adds commentary & promotional mix weighed on post-earnings tape",
            "next_event": "Holiday Pet Spend Read-Through",
            "days_to_event": 18,
            "drivers": [
                "Gross margin expansion slightly offset by conservative Q4 guide",
                "Lagging XLY by -4.32% after failing near prior swing highs",
                "Pulling back into prior consolidation hold zone (~$30-$31)",
            ],
        },
        "pros": [
            "Autoship recurring revenue exceeds 78% of total sales",
            "Chewy Health vet clinics add higher-margin revenue stream",
            "Strong prior hold support cluster in the $30 area",
        ],
        "cons": [
            "Active customer growth remains sluggish post-pandemic",
            "Negative earnings reaction broke short-term 10-day EMA",
            "Promotional retail environment pressures discretionary basket size",
        ],
    },
    {
        "rank": 12,
        "ticker": "RKLB",
        "name": "Rocket Lab USA",
        "sector": "Industrials & Space",
        "catalyst_type": "News / Event",
        "catalyst_bias": "Positive",
        "gex_available": False,
        "price": 25.40,
        "change_pct": 8.20,
        "market_cap_b": 12.6,
        "pe_fwd": 0.0,
        "rev_growth_pct": 55.0,
        "beta": 2.05,
        "week52_low": 3.47,
        "week52_high": 28.05,
        "trend_bias": 0.16,
        "volatility": 0.042,
        "volume_m": 31.8,
        "avg_volume_m": 16.5,
        "oi": {"call_oi": 0, "put_oi": 0, "max_pain": 0.0, "call_wall": 0.0, "put_wall": 0.0, "iv_pct": 84.0, "oi_change_pct": 0.0},
        "sentiment": {"score": 82, "label": "Bullish", "analyst_buy": 10, "analyst_hold": 4, "analyst_sell": 0, "target_price": 29.0, "flow_bias": "No GEX · Prev Hold Levels"},
        "catalyst": {
            "headline": "Multi-launch Electron contract & Neutron pad milestone drives breakout",
            "next_event": "Neutron Hot-Fire Test Window",
            "days_to_event": 16,
            "drivers": [
                "New constellation launch agreement boosted space-systems backlog",
                "Outperforming XLI by +7.65% on nearly 2x average volume",
                "Key price levels anchored on prior $22.50-$23.20 breakout hold",
            ],
        },
        "pros": [
            "Clear #2 Western orbital launch cadence behind SpaceX",
            "Space systems spacecraft manufacturing diversifies launch revenue",
            "Strong multi-month uptrend holding above rising 10/21 EMAs",
        ],
        "cons": [
            "Pre-profitability high-beta profile vulnerable to risk-off tape",
            "Neutron schedule slip could trigger sharp 10-15% air-pocket",
            "Valuation stretched after massive multi-quarter run",
        ],
    },
    {
        "rank": 13,
        "ticker": "SOUN",
        "name": "SoundHound AI Inc.",
        "sector": "Cloud & Software",
        "catalyst_type": "News / Event",
        "catalyst_bias": "Positive",
        "gex_available": False,
        "price": 14.75,
        "change_pct": 9.60,
        "market_cap_b": 5.4,
        "pe_fwd": 0.0,
        "rev_growth_pct": 89.0,
        "beta": 2.35,
        "week52_low": 3.50,
        "week52_high": 24.98,
        "trend_bias": 0.13,
        "volatility": 0.048,
        "volume_m": 58.4,
        "avg_volume_m": 29.0,
        "oi": {"call_oi": 0, "put_oi": 0, "max_pain": 0.0, "call_wall": 0.0, "put_wall": 0.0, "iv_pct": 98.0, "oi_change_pct": 0.0},
        "sentiment": {"score": 74, "label": "Momentum Bullish", "analyst_buy": 5, "analyst_hold": 2, "analyst_sell": 0, "target_price": 17.5, "flow_bias": "No GEX · Prev Hold Levels"},
        "catalyst": {
            "headline": "Global automotive & QSR drive-thru voice AI commercial expansion news",
            "next_event": "CES Voice AI Demo",
            "days_to_event": 28,
            "drivers": [
                "Multi-brand restaurant & OEM vehicle rollouts accelerating ARR",
                "Massive +9.60% surge vs XLK (+0.32%) on retail + momentum flow",
                "Previous hold shelves define clear $13.20 support / $16.40 resistance",
            ],
        },
        "pros": [
            "High-beta conversational AI pure play with accelerating backlog",
            "Strong relative volume (2.0x) confirms catalyst participation",
            "Previous hold levels give clean risk/reward invalidation points",
        ],
        "cons": [
            "High cash burn & historical dilution risk",
            "Extreme daily volatility (~4.8% daily swings) requires tight risk control",
            "Competition from big-tech multimodal voice models",
        ],
    },
    {
        "rank": 14,
        "ticker": "BBAI",
        "name": "BigBear.ai Holdings",
        "sector": "Cloud & Software",
        "catalyst_type": "Analyst Downgrade",
        "catalyst_bias": "Negative",
        "gex_available": False,
        "price": 3.42,
        "change_pct": -7.35,
        "market_cap_b": 0.92,
        "pe_fwd": 0.0,
        "rev_growth_pct": 12.0,
        "beta": 2.25,
        "week52_low": 1.16,
        "week52_high": 4.94,
        "trend_bias": -0.06,
        "volatility": 0.049,
        "volume_m": 34.5,
        "avg_volume_m": 16.0,
        "oi": {"call_oi": 0, "put_oi": 0, "max_pain": 0.0, "call_wall": 0.0, "put_wall": 0.0, "iv_pct": 112.0, "oi_change_pct": 0.0},
        "sentiment": {"score": 34, "label": "Bearish Catalyst", "analyst_buy": 2, "analyst_hold": 2, "analyst_sell": 2, "target_price": 3.25, "flow_bias": "No GEX · Prev Hold Levels"},
        "catalyst": {
            "headline": "Small-cap defense AI downgraded on contract timing & gross margin drag",
            "next_event": "Federal Budget Award Window",
            "days_to_event": 21,
            "drivers": [
                "Analyst cut rating citing slower DoD procurement conversion",
                "Lagging XLK by -7.67% on >2x average sell volume",
                "Small-cap lacking GEX; relying on prior $3.15-$3.25 hold shelf",
            ],
        },
        "pros": [
            "Defense/intelligence AI tailwinds provide occasional contract spikes",
            "Previous base hold around $3.00-$3.15 offers clear bounce reference",
            "Small float can squeeze sharply on positive contract headlines",
        ],
        "cons": [
            "Negative analyst downgrade (-7.35%) broke short-term momentum",
            "Sub-$1B small cap with thin profitability and convertible debt overhang",
            "Lumpy government revenue recognition causes recurring misses",
        ],
    },
    {
        "rank": 15,
        "ticker": "ACHR",
        "name": "Archer Aviation Inc.",
        "sector": "Industrials & Space",
        "catalyst_type": "News / Event",
        "catalyst_bias": "Positive",
        "gex_available": False,
        "price": 8.95,
        "change_pct": 5.75,
        "market_cap_b": 3.8,
        "pe_fwd": 0.0,
        "rev_growth_pct": 0.0,
        "beta": 2.15,
        "week52_low": 2.82,
        "week52_high": 12.40,
        "trend_bias": 0.11,
        "volatility": 0.044,
        "volume_m": 28.4,
        "avg_volume_m": 17.5,
        "oi": {"call_oi": 0, "put_oi": 0, "max_pain": 0.0, "call_wall": 0.0, "put_wall": 0.0, "iv_pct": 94.0, "oi_change_pct": 0.0},
        "sentiment": {"score": 73, "label": "Bullish", "analyst_buy": 7, "analyst_hold": 2, "analyst_sell": 0, "target_price": 11.0, "flow_bias": "No GEX · Prev Hold Levels"},
        "catalyst": {
            "headline": "Defense hybrid-VTOL partnership & FAA Type Certification progress",
            "next_event": "Georgia Facility Flight Test",
            "days_to_event": 19,
            "drivers": [
                "Defense program milestone expanded non-commercial TAM",
                "Beating XLI (+5.20% relative strength) on strong momentum follow-through",
                "Support anchored at prior $8.10-$8.30 consolidation hold",
            ],
        },
        "pros": [
            "Strategic backing from Stellantis & defense partners lowers capex burden",
            "Strong relative strength vs Industrials sector benchmark",
            "Clear previous hold levels define support underneath",
        ],
        "cons": [
            "Pre-revenue commercialization timeline faces FAA certification hurdles",
            "High capital requirements create ongoing equity dilution risk",
            "Volatile small/mid-cap sentiment swings with macro yields",
        ],
    },
    {
        "rank": 16,
        "ticker": "RXRX",
        "name": "Recursion Pharmaceuticals",
        "sector": "Healthcare & Biotech",
        "catalyst_type": "Merger / M&A",
        "catalyst_bias": "Negative",
        "gex_available": False,
        "price": 6.18,
        "change_pct": -5.90,
        "market_cap_b": 1.85,
        "pe_fwd": 0.0,
        "rev_growth_pct": 18.0,
        "beta": 1.98,
        "week52_low": 4.95,
        "week52_high": 12.25,
        "trend_bias": -0.07,
        "volatility": 0.043,
        "volume_m": 16.4,
        "avg_volume_m": 9.8,
        "oi": {"call_oi": 0, "put_oi": 0, "max_pain": 0.0, "call_wall": 0.0, "put_wall": 0.0, "iv_pct": 88.0, "oi_change_pct": 0.0},
        "sentiment": {"score": 38, "label": "Bearish Catalyst", "analyst_buy": 4, "analyst_hold": 4, "analyst_sell": 2, "target_price": 7.5, "flow_bias": "No GEX · Prev Hold Levels"},
        "catalyst": {
            "headline": "Post-merger pipeline reprioritization & Phase 2 readout delay",
            "next_event": "Updated R&D Cash Runway Update",
            "days_to_event": 22,
            "drivers": [
                "Post-Exscientia merger integration narrowed near-term clinical catalysts",
                "Underperforming XBI (-5.50% relative strength) on sell pressure",
                "Small cap (<$2B) tracking prior $5.75-$5.90 multi-month hold floor",
            ],
        },
        "pros": [
            "NVIDIA-backed AI drug-discovery compute cluster remains strategic asset",
            "Cost synergies from merger extend cash runway",
            "Approaching well-tested historical hold floor near $5.75",
        ],
        "cons": [
            "Negative clinical timeline catalyst keeps institutional buyers sidelined",
            "Trading below 50-day and 200-day EMAs",
            "High R&D burn keeps biotech dilution overhang active",
        ],
    },
    {
        "rank": 17,
        "ticker": "SMR",
        "name": "NuScale Power Corp.",
        "sector": "Energy & Power",
        "catalyst_type": "Analyst Upgrade",
        "catalyst_bias": "Positive",
        "gex_available": False,
        "price": 19.65,
        "change_pct": 6.90,
        "market_cap_b": 1.92,
        "pe_fwd": 0.0,
        "rev_growth_pct": 45.0,
        "beta": 2.18,
        "week52_low": 3.05,
        "week52_high": 32.30,
        "trend_bias": 0.12,
        "volatility": 0.045,
        "volume_m": 15.6,
        "avg_volume_m": 8.9,
        "oi": {"call_oi": 0, "put_oi": 0, "max_pain": 0.0, "call_wall": 0.0, "put_wall": 0.0, "iv_pct": 92.0, "oi_change_pct": 0.0},
        "sentiment": {"score": 76, "label": "Bullish", "analyst_buy": 6, "analyst_hold": 3, "analyst_sell": 0, "target_price": 24.0, "flow_bias": "No GEX · Prev Hold Levels"},
        "catalyst": {
            "headline": "Analyst upgrade on AI data-center baseload nuclear PPA pipeline",
            "next_event": "NRC Design Approval Milestone",
            "days_to_event": 25,
            "drivers": [
                "Upgraded on rising utility interest in 77-MWe SMR modules",
                "Outperforming XLE by +6.52% on strong upward volume",
                "Previous hold support shelf at $17.80-$18.20 underpins move",
            ],
        },
        "pros": [
            "Only NRC-certified small modular reactor design in the US",
            "Secular AI data-center power demand tailwind",
            "Strong rebound off prior 50-day EMA & hold level",
        ],
        "cons": [
            "Commercial reactor deployment remains multi-year away",
            "Small-cap volatility produces sharp 8-12% swings",
            "Project financing & Fluor ownership overhang",
        ],
    },
    {
        "rank": 18,
        "ticker": "KULR",
        "name": "KULR Technology Group",
        "sector": "Energy & Power",
        "catalyst_type": "Analyst Downgrade",
        "catalyst_bias": "Negative",
        "gex_available": False,
        "price": 1.48,
        "change_pct": -6.15,
        "market_cap_b": 0.41,
        "pe_fwd": 0.0,
        "rev_growth_pct": 34.0,
        "beta": 2.45,
        "week52_low": 0.22,
        "week52_high": 2.40,
        "trend_bias": -0.05,
        "volatility": 0.052,
        "volume_m": 22.1,
        "avg_volume_m": 11.4,
        "oi": {"call_oi": 0, "put_oi": 0, "max_pain": 0.0, "call_wall": 0.0, "put_wall": 0.0, "iv_pct": 115.0, "oi_change_pct": 0.0},
        "sentiment": {"score": 36, "label": "Bearish Catalyst", "analyst_buy": 2, "analyst_hold": 1, "analyst_sell": 1, "target_price": 1.50, "flow_bias": "No GEX · Prev Hold Levels"},
        "catalyst": {
            "headline": "Valuation downgrade & ATM equity offering overhang pressures shares",
            "next_event": "Battery Safety Contract Update",
            "days_to_event": 17,
            "drivers": [
                "Downgrade cited recent parabolic run vs near-term revenue base",
                "Lagging XLE by -6.53% with heavy small-cap turnover",
                "No GEX available; watching prior $1.34-$1.38 hold zone",
            ],
        },
        "pros": [
            "NASA/defense thermal-management battery safety IP",
            "High liquidity for a sub-$1B small cap",
            "Clear prior hold support around $1.35 if selling exhausts",
        ],
        "cons": [
            "Negative downgrade + equity issuance overhang (-6.15%)",
            "Micro/small-cap profile carries sharp drawdown risk",
            "Unprofitable with volatile quarter-to-quarter bookings",
        ],
    },
]


def classify_cap_tier(market_cap_b: float) -> str:
    """Classify equity into Small Cap (<$2B), Mid Cap ($2B-$10B), or Large Cap (>=$10B)."""
    if market_cap_b < 2.0:
        return "Small Cap"
    if market_cap_b < 10.0:
        return "Mid Cap"
    return "Large Cap"


def _cluster_hold_levels(
    candidates: list[tuple[float, str]],
    tolerance_pct: float = 0.015,
) -> list[dict[str, Any]]:
    """Cluster nearby historical swing prices into hold shelves ranked by touches & recency."""
    clusters: list[dict[str, Any]] = []
    for px, date_str in candidates:
        matched = None
        for cl in clusters:
            if abs(px - cl["level"]) / max(0.01, cl["level"]) <= tolerance_pct:
                matched = cl
                break
        if matched:
            n = matched["touches"]
            matched["level"] = round((matched["level"] * n + px) / (n + 1), 2)
            matched["touches"] = n + 1
            if date_str > matched["last_date"]:
                matched["last_date"] = date_str
        else:
            clusters.append({"level": round(px, 2), "touches": 1, "last_date": date_str})
    # Sort by most touches, then most recent date
    clusters.sort(key=lambda c: (c["touches"], c["last_date"]), reverse=True)
    return clusters


def compute_previous_hold_levels(
    price: float,
    dates: list[str],
    highs: list[float],
    lows: list[float],
    closes: list[float],
) -> dict[str, Any]:
    """
    Compute Support & Resistance levels anchored on prior historical hold shelves
    (swing-low hold floors and swing-high rejection ceilings) when GEX is unavailable.
    """
    n = len(closes)
    swing_lows: list[tuple[float, str]] = []
    swing_highs: list[tuple[float, str]] = []

    for i in range(2, n - 2):
        if lows[i] <= lows[i - 1] and lows[i] <= lows[i - 2] and lows[i] <= lows[i + 1] and lows[i] <= lows[i + 2]:
            if lows[i] < price * 0.992:
                swing_lows.append((float(lows[i]), dates[i]))
        if highs[i] >= highs[i - 1] and highs[i] >= highs[i - 2] and highs[i] >= highs[i + 1] and highs[i] >= highs[i + 2]:
            if highs[i] > price * 1.008:
                swing_highs.append((float(highs[i]), dates[i]))

    sup_clusters = _cluster_hold_levels(swing_lows)
    res_clusters = _cluster_hold_levels(swing_highs)

    # Pick S1 (closest significant hold below price) and S2 (deeper hold below S1)
    near_sup = sorted(
        [c for c in sup_clusters if c["level"] <= price * 0.988],
        key=lambda c: (abs(price - c["level"]) / max(0.01, price)) - (c["touches"] * 0.015),
    )
    if near_sup:
        s1_info = near_sup[0]
    else:
        fallback_s1 = min(min(lows[-20:]), price * 0.96)
        s1_info = {"level": round(min(fallback_s1, price * 0.985), 2), "touches": 1, "last_date": dates[-min(20, n)]}

    deeper_sup = [c for c in sup_clusters if c["level"] < s1_info["level"] * 0.978]
    if deeper_sup:
        s2_info = max(deeper_sup, key=lambda c: c["touches"])
    else:
        fallback_s2 = min(min(lows[-60:] if n >= 60 else lows), s1_info["level"] * 0.95)
        s2_info = {"level": round(min(fallback_s2, s1_info["level"] * 0.97), 2), "touches": 1, "last_date": dates[-min(60, n)]}

    # Pick R1 (closest significant supply/hold above price) and R2 (higher hold above R1)
    near_res = sorted(
        [c for c in res_clusters if c["level"] >= price * 1.012],
        key=lambda c: (abs(c["level"] - price) / max(0.01, price)) - (c["touches"] * 0.015),
    )
    if near_res:
        r1_info = near_res[0]
    else:
        fallback_r1 = max(max(highs[-20:]), price * 1.04)
        r1_info = {"level": round(max(fallback_r1, price * 1.015), 2), "touches": 1, "last_date": dates[-min(20, n)]}

    higher_res = [c for c in res_clusters if c["level"] > r1_info["level"] * 1.022]
    if higher_res:
        r2_info = max(higher_res, key=lambda c: c["touches"])
    else:
        fallback_r2 = max(max(highs[-60:] if n >= 60 else highs), r1_info["level"] * 1.05)
        r2_info = {"level": round(max(fallback_r2, r1_info["level"] * 1.03), 2), "touches": 1, "last_date": dates[-min(60, n)]}

    s1 = round(min(s1_info["level"], price * 0.988), 2)
    s2 = round(min(s2_info["level"], s1 * 0.975), 2)
    r1 = round(max(r1_info["level"], price * 1.012), 2)
    r2 = round(max(r2_info["level"], r1 * 1.022), 2)
    pivot = round((s1 + r1 + price) / 3.0, 2)

    return {
        "s2": s2,
        "s1": s1,
        "pivot": pivot,
        "r1": r1,
        "r2": r2,
        "s1_hold_date": s1_info["last_date"],
        "s1_touches": s1_info["touches"],
        "s2_hold_date": s2_info["last_date"],
        "s2_touches": s2_info["touches"],
        "r1_hold_date": r1_info["last_date"],
        "r1_touches": r1_info["touches"],
        "r2_hold_date": r2_info["last_date"],
        "r2_touches": r2_info["touches"],
    }


def _extract_etf_change_pct(quote: dict[str, Any] | None, fallback: float) -> float:
    """Extract live percentage move from a CNBC ETF quote or use calibrated baseline."""
    if not quote:
        return round(fallback, 2)
    pct = _parse_num(quote.get("change_pct"))
    if pct is not None:
        return round(pct, 2)
    last_px = _parse_num(quote.get("last"))
    prev_px = _parse_num(quote.get("previous_day_closing"))
    if last_px and prev_px and prev_px > 0:
        return round(((last_px - prev_px) / prev_px) * 100.0, 2)
    return round(fallback, 2)


def analyze_momentum_stock(
    entry: dict[str, Any],
    sector_changes: dict[str, float],
    live: bool = False,
    live_quote: dict[str, Any] | None = None,
) -> tuple[dict[str, Any], str]:
    """Analyze a single momentum stock with catalyst, sector strength, and GEX or hold levels."""
    base_item, source = analyze_stock(entry, live=live, live_quote=live_quote)

    # Fetch history for previous hold levels when needed (lightweight: reuse chart dates/closes if live failed)
    history = None
    if live:
        history = fetch_cnbc_chart(entry["ticker"], live_quote=live_quote) or fetch_yahoo_chart(entry["ticker"])
    if not history:
        history = generate_calibrated_history(entry)

    price = float(base_item["price"])
    hold_levels = compute_previous_hold_levels(
        price=price,
        dates=history["dates"],
        highs=history["highs"],
        lows=history["lows"],
        closes=history["closes"],
    )

    gex_available = bool(entry.get("gex_available", False))
    if gex_available and base_item["oi"].get("call_wall", 0) > 0 and base_item["oi"].get("put_wall", 0) > 0:
        call_wall = round(float(base_item["oi"]["call_wall"]), 2)
        put_wall = round(float(base_item["oi"]["put_wall"]), 2)
        gamma_flip = round(float(base_item["oi"]["max_pain"]), 2)
        level_source = "GEX + Options Walls"
        s1 = min(base_item["levels"]["s1"], put_wall) if put_wall < price else base_item["levels"]["s1"]
        r1 = max(base_item["levels"]["r1"], call_wall) if call_wall > price else base_item["levels"]["r1"]
        levels = {
            **base_item["levels"],
            "s1": round(min(s1, price * 0.988), 2),
            "r1": round(max(r1, price * 1.012), 2),
        }
        levels["s2"] = round(min(levels["s2"], levels["s1"] * 0.975), 2)
        levels["r2"] = round(max(levels["r2"], levels["r1"] * 1.022), 2)
    else:
        gex_available = False
        call_wall = None
        put_wall = None
        gamma_flip = None
        level_source = "Previous Hold Levels"
        levels = {
            "s2": hold_levels["s2"],
            "s1": hold_levels["s1"],
            "pivot": hold_levels["pivot"],
            "r1": hold_levels["r1"],
            "r2": hold_levels["r2"],
        }

    dist_s1 = round(((price - levels["s1"]) / price) * 100.0, 2)
    dist_r1 = round(((levels["r1"] - price) / price) * 100.0, 2)
    levels["dist_s1_pct"] = dist_s1
    levels["dist_r1_pct"] = dist_r1
    levels["risk_reward"] = round((levels["r1"] - price) / max(0.01, price - levels["s1"]), 2)

    # Sector strength comparison
    bench = SECTOR_BENCHMARKS.get(entry["sector"], {"etf": "SPY", "name": "SPDR S&P 500", "baseline_change_pct": 0.25})
    sector_etf = bench["etf"]
    sector_chg = sector_changes.get(sector_etf, bench["baseline_change_pct"])

    reg_chg = float(base_item["change_pct"])
    ext_chg = base_item.get("ext_change_pct")
    effective_chg = reg_chg
    if ext_chg is not None and abs(float(ext_chg)) > abs(reg_chg):
        effective_chg = float(ext_chg)

    rel_strength = round(effective_chg - sector_chg, 2)
    if rel_strength >= 1.5:
        rs_label = "Leading Sector"
    elif rel_strength > 0:
        rs_label = "Outperforming"
    elif rel_strength <= -1.5:
        rs_label = "Lagging Sector"
    else:
        rs_label = "Underperforming"

    cap_b = float(base_item["market_cap_b"])
    cap_tier = classify_cap_tier(cap_b)
    meets_2pct = abs(effective_chg) >= 2.0
    if effective_chg >= 2.0:
        move_dir = "Positive (+2%+)"
    elif effective_chg <= -2.0:
        move_dir = "Negative (-2%-)"
    else:
        move_dir = "Watch (<2%)"

    item = {
        **base_item,
        "levels": levels,
        "cap_tier": cap_tier,
        "catalyst_type": entry["catalyst_type"],
        "catalyst_bias": entry["catalyst_bias"],
        "effective_change_pct": round(effective_chg, 2),
        "meets_move_threshold": meets_2pct,
        "move_direction": move_dir,
        "sector_comparison": {
            "etf": sector_etf,
            "etf_name": bench["name"],
            "sector_change_pct": round(sector_chg, 2),
            "relative_strength_pct": rel_strength,
            "strength_label": rs_label,
        },
        "level_profile": {
            "gex_available": gex_available,
            "level_source": level_source,
            "gamma_flip": gamma_flip,
            "call_wall": call_wall,
            "put_wall": put_wall,
            "net_gex_bias": ("Positive Gamma" if price >= gamma_flip else "Negative Gamma") if gamma_flip else "GEX Unavailable",
            "hold_levels": hold_levels,
        },
    }
    return item, source


def get_writable_momentum_file() -> Path:
    """Return the writable momentum snapshot path."""
    return get_writable_data_dir() / "momentum_data.json"


def read_momentum_snapshot() -> dict[str, Any] | None:
    """Read the latest momentum snapshot from writable storage or bundled data."""
    for candidate in (get_writable_momentum_file(), MOMENTUM_OUTPUT_FILE):
        if candidate.exists():
            try:
                return json.loads(candidate.read_text(encoding="utf-8"))
            except json.JSONDecodeError:
                continue
    return None


def run_momentum_analysis(live: bool = False) -> dict[str, Any]:
    """Run full Momentum Stocks catalyst + sector-strength analysis and persist output JSON."""
    writable_dir = get_writable_data_dir()
    writable_dir.mkdir(parents=True, exist_ok=True)
    writable_output = get_writable_momentum_file()

    sector_changes: dict[str, float] = {
        info["etf"]: info["baseline_change_pct"] for info in SECTOR_BENCHMARKS.values()
    }
    quotes_map: dict[str, dict[str, Any]] = {}

    if live:
        stock_tickers = [e["ticker"] for e in MOMENTUM_CATALOG]
        etf_tickers = sorted({info["etf"] for info in SECTOR_BENCHMARKS.values()})
        quotes_map = fetch_cnbc_batch_quotes(stock_tickers + etf_tickers)
        for info in SECTOR_BENCHMARKS.values():
            etf = info["etf"]
            sector_changes[etf] = _extract_etf_change_pct(quotes_map.get(etf), info["baseline_change_pct"])
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
            results = list(
                pool.map(
                    lambda entry: analyze_momentum_stock(
                        entry,
                        sector_changes=sector_changes,
                        live=True,
                        live_quote=quotes_map.get(entry["ticker"]),
                    ),
                    MOMENTUM_CATALOG,
                )
            )
    else:
        results = [
            analyze_momentum_stock(entry, sector_changes=sector_changes, live=False)
            for entry in MOMENTUM_CATALOG
        ]

    stocks = [item for item, _ in results]
    live_count = sum(1 for _, src in results if src == "live")

    if live and live_count == 0:
        existing = read_momentum_snapshot()
        if existing and existing.get("live_count", 0) > 0:
            existing["refresh_warning"] = "Offline/sandboxed: kept latest live momentum snapshot"
            return existing

    # Rank dynamically by absolute percentage move so biggest catalyst movers lead
    stocks.sort(key=lambda s: abs(s["effective_change_pct"]), reverse=True)
    for idx, st in enumerate(stocks, start=1):
        st["rank"] = idx

    qualifying = [s for s in stocks if s["meets_move_threshold"]]
    pos_movers = sum(1 for s in qualifying if s["effective_change_pct"] >= 2.0)
    neg_movers = sum(1 for s in qualifying if s["effective_change_pct"] <= -2.0)
    beating_sector = sum(1 for s in stocks if s["sector_comparison"]["relative_strength_pct"] > 0)
    gex_count = sum(1 for s in stocks if s["level_profile"]["gex_available"])
    hold_count = len(stocks) - gex_count
    cap_counts = {
        "Small Cap": sum(1 for s in stocks if s["cap_tier"] == "Small Cap"),
        "Mid Cap": sum(1 for s in stocks if s["cap_tier"] == "Mid Cap"),
        "Large Cap": sum(1 for s in stocks if s["cap_tier"] == "Large Cap"),
    }

    now_iso = dt.datetime.now().astimezone().isoformat(timespec="seconds")
    today_str = dt.date.today().isoformat()
    mode_label = (
        "Live Real-Time Quotes"
        if live_count == len(stocks)
        else (f"Hybrid ({live_count}/{len(stocks)} Live)" if live_count > 0 else "Dec 2026 Catalyst Baseline")
    )

    payload = {
        "generated_at": now_iso,
        "task_date": today_str,
        "data_mode": mode_label,
        "live_count": live_count,
        "sector_benchmarks": sector_changes,
        "summary": {
            "total_stocks": len(stocks),
            "qualifying_2pct_count": len(qualifying),
            "positive_2pct_count": pos_movers,
            "negative_2pct_count": neg_movers,
            "beating_sector_count": beating_sector,
            "gex_levels_count": gex_count,
            "hold_levels_count": hold_count,
            "cap_counts": cap_counts,
            "daily_brief": (
                f"Tracking {len(stocks)} multi-cap catalyst names ({cap_counts['Small Cap']} Small, "
                f"{cap_counts['Mid Cap']} Mid, {cap_counts['Large Cap']} Large): "
                f"{pos_movers} positive (+2%+) and {neg_movers} negative (-2%-) movers vs sector ETFs, "
                f"with {hold_count} names using Previous Hold support/resistance where GEX is unavailable."
            ),
        },
        "stocks": stocks,
    }

    writable_output.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return payload


def main() -> None:
    parser = argparse.ArgumentParser(description="Run Glassview Momentum Stocks catalyst analysis.")
    parser.add_argument("--live", action="store_true", help="Fetch live CNBC/Yahoo quotes and sector ETFs.")
    args = parser.parse_args()
    result = run_momentum_analysis(live=args.live)
    print(
        f"Momentum analyzed {result['summary']['total_stocks']} stocks | "
        f"±2% Movers: {result['summary']['qualifying_2pct_count']} | "
        f"Mode: {result['data_mode']}"
    )


if __name__ == "__main__":
    main()
