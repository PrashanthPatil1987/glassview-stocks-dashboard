# Glassview 20 — Top 20 Stocks Daily Dashboard

A frosted-glass (**Glassview**) equity intelligence dashboard tracking the **Top 20 US Stocks** as a daily analysis task:
- **Daily Analysis Engine** (`daily_analyzer.py`): Computes **EMA 10, 21, 50, 200**, **Support (S1, S2)** & **Resistance (R1, R2)** levels, **RSI(14)**, **ATR(14)**, **Open Interest (Call OI, Put OI, PCR, Max Pain, Call/Put Walls, IV)**, **Sentiment**, **Catalysts**, and **Pros & Cons**.
- **Interactive Click-Through Deep Dive**: Click any stock card or matrix row to inspect its 90-day interactive **Price + EMA 10/21/50/200** chart, S/R levels, OI split, Catalyst countdown, Analyst Consensus, Extra Stats, and Daily Analyst Notes.
- **Daily Task Persistence**: Mark stocks reviewed and save daily trade notes in `data/daily_journal.json`.

## Quick Start

```bash
# 1. Start the local server (serves http://127.0.0.1:8765)
python3 server.py

# 2. Optional: Run a live daily data refresh from your terminal (requires internet)
python3 daily_analyzer.py --live
```

## Automating the Daily Task (Optional)

Add a weekday pre-market cron entry (`crontab -e`) to refresh `data/stocks_data.json` every weekday at 8:45 AM:

```cron
45 8 * * 1-5 cd /Users/prashanthpatilshinde/.gemini/antigravity/scratch/glassview-stocks-dashboard && /usr/bin/python3 daily_analyzer.py --live
```
