"""The desk service: stock screen, AI scan and review, forex. Only Option Hub's proxy talks to it (/api/desk/*)."""
import os
import threading
from typing import Literal

import uvicorn
from fastapi import Body, Depends, FastAPI, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

import ai
import backtest
import bench
import company
import cross15
import fx
import htf
import ict
import market
import newsscan
import play
import rules
import screen
import sectors
import stage
import track

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
SYM = r"^[A-Z0-9&-]{1,20}$"
SYMS = r"^[A-Z0-9&,-]{1,6000}$"


@app.exception_handler(RuntimeError)     # on its own: after a bare Exception handler the connection is dropped, and the next POST fails
@app.exception_handler(Exception)
def failed(_: Request, e: Exception):
    # RuntimeError carries a sentence written for the reader; anything else may hold paths or keys.
    text = str(e) if type(e) is RuntimeError else "The AI model or a data source failed. Try again."
    print(f"desk: {type(e).__name__}: {str(e)[:300]}", flush=True)
    return JSONResponse({"error": text}, 200)


@app.get("/api/status")
def status():
    return {"ready": screen.STATE["data"] is not None}


@app.get("/api/screen")
def get_screen():
    return screen.data()


@app.get("/api/cross15")
def get_cross15():
    return cross15.data()


@app.get("/api/company")
def get_company(syms: str = Query(pattern=SYMS)):
    return company.many(syms.split(",")[:60])


@app.get("/api/ai/status")
def ai_status():
    return ai.status()


@app.get("/api/ai/scan")
def ai_scan(q: str = Query(min_length=3, max_length=300), syms: str | None = Query(None, pattern=SYMS)):
    return ai.scan(q.strip(), set(syms.split(",")) if syms else None)


@app.get("/api/ai/holding")
def ai_holding(sym: str = Query(pattern=SYM), fresh: str = ""):
    return ai.holding(sym, fresh == "1")


@app.get("/api/ai/news")
def ai_news(sym: str = Query(pattern=SYM), days: Literal["7", "30", "90"] = "30", run: str = ""):
    return newsscan.scan(sym, int(days), run == "1")


@app.get("/api/ai/review")
def ai_review(sym: str = Query(pattern=SYM)):
    return ai.review(sym)


@app.get("/api/fx/screen")
def fx_screen(tf: str = Query("60m", pattern="^(15m|60m|4h)$")):
    return fx.scan(tf)


@app.get("/api/fx/chart")
def fx_chart(sym: str = Query(pattern="^[A-Z]{6}$"), tf: str = Query("60m", pattern="^(1m|5m|15m|60m|4h|1d)$")):
    return fx.chart(sym, tf)


@app.get("/api/fx/live")
def fx_live(sym: str = Query(pattern="^[A-Z]{6}$"), tf: str = Query("60m", pattern="^(1m|5m|15m|60m|4h|1d)$")):
    return fx.live(sym, tf)


@app.get("/api/fx/trades")
def fx_trades(sym: str = Query(pattern="^[A-Z]{6}$"), tf: str = Query("60m", pattern="^(1m|5m|15m|60m|4h)$"), strat: str = Query(max_length=60)):
    return fx.pair_trades(sym, tf, strat)


@app.get("/api/fx/market")
def fx_market():
    return market.overview()


@app.get("/api/fx/stage")
def fx_stage():
    return stage.board()


@app.get("/api/fx/htf")
def fx_htf(tf: str = Query("60m", pattern="^(60m|4h|1d)$")):
    return htf.board(tf)


@app.get("/api/fx/htf/plot")
def fx_htf_plot(sym: str = Query(pattern="^[A-Z]{6}$"), tf: str = Query("60m", pattern="^(60m|4h|1d)$")):
    return htf.plot(sym, tf)


@app.get("/api/fx/pair")
def fx_pair(sym: str = Query(pattern="^[A-Z]{6}$"), tf: str = Query("60m", pattern="^(1m|5m|15m|60m|4h)$")):
    return backtest.performance(sym, tf)


@app.get("/api/backtest")
def run_backtest(market: str = Query(pattern="^(fx|swing)$"), strat: str = Query(max_length=60), tf: str = Query("60m", pattern="^(15m|60m|4h)$"), sym: str | None = Query(None, pattern=SYM),
                 rr: float = Query(2, ge=0.5, le=10), hold: int = Query(48, ge=5, le=250), side: str = Query("both", pattern="^(both|buy|sell)$"), lots: float = Query(0.01, ge=0.01, le=100),
                 spread: float | None = Query(None, ge=0, le=500), sl: float | None = Query(None, ge=1, le=20000), tp: float | None = Query(None, ge=1, le=20000), checks: str = Query("full", pattern="^(full|trend)$")):
    """side, lots, and spread, sl and tp in pips are for forex; checks is for the playbook's setups."""
    return backtest.run(market, strat, tf, sym, rr, hold, {"both": 0, "buy": 1, "sell": -1}[side], lots, spread, sl, tp, checks == "full")


LENGTH = "^(1m|5m|15m|30m|60m|4h|1d)$"


def exits(sl: float = Query(0, ge=0, le=99999), unit: str = Query("pips", pattern="^(pips|usd)$"), trail: str = Query("none", pattern="^(none|entry|pips|atr)$"), by: float = Query(3, gt=0, le=20000),
          side: str = Query("both", pattern="^(both|buy|sell)$"), lots: float = Query(0.01, ge=0.01, le=100), spread: float | None = Query(None, ge=0, le=500)):
    """sl is the largest loss of a trade, in pips or dollars; 0 leaves the stop to the strategy. by belongs to trail: pips, or times the ATR."""
    return {"sl": sl, "unit": unit, "trail": trail, "by": by, "only": {"both": 0, "buy": 1, "sell": -1}[side], "lots": lots, "spread": spread}


@app.get("/api/backtest/compare")
def compare_strategies(sym: str = Query(pattern="^[A-Z]{6}$"), tf: str = Query(pattern=LENGTH), q: dict = Depends(exits)):
    return bench.compare(sym, tf, **q)


@app.get("/api/backtest/chart")
def backtest_chart(sym: str = Query(pattern="^[A-Z]{6}$"), tf: str = Query(pattern=LENGTH), strat: str = Query(max_length=60), view: str = Query("1d", pattern=LENGTH), at: int | None = Query(None, ge=0), q: dict = Depends(exits)):
    return bench.chart(sym, tf, strat, view, at, **q)


@app.get("/api/fx/pairs")
def fx_pairs():
    return [{k: p[k] for k in ("sym", "group")} for p in fx.PAIRS]


@app.get("/api/playbook")
def get_playbook():
    return play.setups()


@app.get("/api/playbook/table")
def playbook_table(checks: str = Query("full", pattern="^(full|trend)$")):
    return play.table(checks == "full")


class Signal(BaseModel):
    id: str = Field(max_length=60)
    kind: Literal["ict_fx", "ict_swing", "playbook"]
    sym: str = Field(pattern=SYM)
    side: Literal[1, -1]
    ts: float
    entry: float
    stop: float
    target: float
    strat: str | None = Field(None, max_length=60)
    at: int | None = None


@app.post("/api/track")
def track_signals(signals: list[Signal] = Body(embed=True, max_length=2000)):
    return track.results([s.model_dump() for s in signals])


@app.get("/api/strategies")
def strategies():
    return rules.listing()


@app.post("/api/strategies")
def change_strategies(body: dict):
    if "remove" in body:
        rules.remove(body["remove"])
    else:
        rules.save(body)
    return rules.listing()


@app.get("/api/sectors")
def get_sectors():
    return sectors.table()


@app.get("/api/ict")
def ict_setups(market: str = Query(pattern="^(fx|swing)$")):
    return ict.setups(market)


@app.get("/api/fx/bridge")
def fx_bridge():
    return fx.bridge()


@app.get("/api/fx/favourites")
def fx_favourites():
    return {"list": fx.favourites()}


@app.post("/api/fx/favourites")
def fx_save_favourites(rows: list[str] = Body(embed=True, alias="list", max_length=100)):
    return {"list": fx.save_favourites(rows)}


@app.get("/api/fx/sync")
def fx_sync():
    return fx.sync()


if __name__ == "__main__":
    threading.Thread(target=screen.run, daemon=True).start()
    uvicorn.run(app, host=os.environ.get("HOST", "127.0.0.1"), port=int(os.environ.get("PORT", "8811")), log_level="warning")
