# Swing engine

The Python calculations behind Option Hub's "Swing trading" pages: smart-money structure, the sector map,
the research note and the swing backtest. It is a copy of the Market Lab project (MIT, see `LICENSE`)
without its web pages. Two changes: `PORT` in `app.py` can be set, and the radar
(`lab/swing_live.py`, `last_close` in `sm/market.py`) scans until it has the last close's candles and then compares its
stocks with the live prices every minute of market hours. Market Lab scans once, on whatever candles it has.

- Set up once (Python 3.10+; downloads 5 years of daily prices and runs the backtest, 10–20 minutes): `npm run swing:setup`
- Start: `npm run dev` starts it with the site; `npm run swing` starts it alone.
- Tests: `.venv/bin/python -m unittest discover tests` from this folder.

Index and share prices come from NSE's public MCP servers (`sx/nse.py`), once a minute, with NSE's daily files as the backup.
Market Lab asks NSE's website instead, which refuses many networks. Yahoo still gives the 5-second prices and the candles.

If a Market Lab is already running on port 8810, the site uses that one and no second copy starts, so Yahoo
and NSE are never asked twice. The radar then lacks the change above: stop that Market Lab, or set `SWING_PORT` and
`MARKET_LAB_URL` to another port to run both.

To take a newer Market Lab, copy `app.py`, `sources.py`, `lab/`, `sm/`, `sx/` and `tests/test_data.py` over this
folder and make the two changes again. `lab/playbook.py` (the forex playbook) is Option Hub's own file: keep it. Prices, results and backtest data live in `data/`, which git ignores.
