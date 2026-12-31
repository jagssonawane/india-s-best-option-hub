"""The daemon between MetaTrader and the desk service in Docker: a container cannot start MetaTrader's Wine.
macOS keeps it running (npm run desk:bridge). It connects while MetaTrader is open, never opens it, writes the candles into
the folder the container also reads, and answers this computer only. Prices are read; no order function exists here or in mt5_sync.py."""
import os
import socket
import threading
import time

import uvicorn
from fastapi import Depends, FastAPI, HTTPException, Query
from starlette.middleware.trustedhost import TrustedHostMiddleware

import fx

BEAT = 20               # seconds; shorter than fx.IDLE, so the connection stays open


def desk_runs():
    """The desk service of "npm run dev" reads MetaTrader itself, and two programs must not write the same candle files."""
    with socket.socket() as s:
        s.settimeout(1)
        return s.connect_ex(("127.0.0.1", int(os.environ.get("DESK_PORT", "8811")))) == 0


def alone():
    if desk_runs():
        raise HTTPException(503, "npm run dev is using MetaTrader")


app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, dependencies=[Depends(alone)])
# A web page that points its own name at this computer is turned away.
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost", "host.docker.internal"])


@app.get("/ask")
def ask(sym: str = Query(pattern="^[A-Z]{6}$"), tf: str = Query(pattern="^(1m|5m|15m|30m|60m|4h|1d)$"), what: str | None = Query(None, pattern="^(tick|history|long)$")):
    got, problem = fx.ask(sym, tf, *([what] if what else []))
    return {"got": got and got.decode(), "problem": problem}


@app.get("/bridge")
def bridge():
    return fx.bridge()


@app.post("/sync")
def sync():
    return fx.sync()


def beat():
    """Asks for one price, which connects to an open MetaTrader and keeps that connection. Returns the state for the log."""
    if desk_runs():
        return "waiting: npm run dev is using MetaTrader"
    sym = next(iter((fx.meta() or {}).get("pairs", {})), "EURUSD")
    return fx.ask(sym, "5m", "tick")[1] or "connected to MetaTrader"


def keep_connected():
    was = None
    while True:
        try:
            now = beat()
        except Exception as e:                  # the daemon outlives any single failure
            now = f"{type(e).__name__}: {e}"
        if now != was:
            print(time.strftime("%Y-%m-%d %H:%M:%S"), now, flush=True)
            was = now
        time.sleep(BEAT)


if __name__ == "__main__":
    threading.Thread(target=keep_connected, daemon=True).start()
    uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("MT5_BRIDGE_PORT", "8813")), log_level="warning")
