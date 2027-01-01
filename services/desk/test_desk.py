"""python -m pytest -q  (no network, no MetaTrader, no AI key needed)"""
import os
import json
from pathlib import Path
import sys
import types

import numpy as np
import pandas as pd
import pytest

import ai
import backtest
import bench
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
from lab import playbook as P


def stock(sym, strat=None, **k):
    return {"sym": sym, "turnover_cr": 100, "rsi": 50, "signals": [{"strat": strat}] if strat else [], **k}


def plan(**k):
    return ai.Plan(**{"strategies": [], "match": "any", "rules": [], "sort": "rsi", "descending": True, "explanation": "", "not_covered": [], **k})


def test_plan_filters_sorts_and_counts_each_step():
    rows = [stock("A", "Bull flag", rsi=30), stock("B", "Bull flag", rsi=60), stock("C", rsi=70), stock("D", "Bull flag", rsi=None)]
    got, steps, _ = ai.apply(plan(strategies=["Bull flag"], rules=[ai.Rule(field="rsi", op="<=", value=65)]), rows)
    assert [r["sym"] for r in got] == ["B", "A"]            # C has no setup, D has no RSI
    assert [s["left"] for s in steps] == [4, 3, 2]


def test_company_rules_leave_out_stocks_without_figures_and_say_so():
    rows = [stock("A"), stock("B"), stock("C")]
    figures = lambda syms: {"A": {"de": 0.2}, "B": {"de": 3}, "C": None}
    got, _, notes = ai.apply(plan(rules=[ai.Rule(field="de", op="<=", value=0.5)]), rows, figures)
    assert [r["sym"] for r in got] == ["A"] and "1 of 3" in notes[0]


def test_a_plan_cannot_name_an_unknown_strategy_or_field():
    with pytest.raises(ValueError):
        plan(strategies=["Buy everything"])
    with pytest.raises(ValueError):
        ai.Rule(field="__class__", op=">=", value=1)


def test_a_sentence_with_a_number_of_its_own_is_dropped():
    known = ai._numbers('{"P/E": 111.3, "win": 61.5, "price": 146949.0}')
    assert ai.grounded("P/E 111.3 and a 62% win rate; market cap ₹1,46,949", known)
    assert not ai.grounded("Could reach ₹3,500", known)


def series(closes, spread=10):
    i = pd.date_range("2026-01-05", periods=len(closes), freq="1h", tz="EET")
    c = np.array(closes, float)
    o = np.r_[c[0], c[:-1]]
    return pd.DataFrame({"open": o, "high": np.maximum(o, c) + 0.0001, "low": np.minimum(o, c) - 0.0001, "close": c, "volume": 1, "spread": spread}, index=i)


def run(monkeypatch, closes, at=70, stop=1.09, **k):
    d = series(closes, **k)
    n = len(d)
    f = {"n": n, "dup": np.ones(n, bool), **{a: d[b].values for a, b in (("o", "open"), ("h", "high"), ("l", "low"), ("c", "close"))}}
    sig = np.zeros(n, bool)
    sig[at] = True
    monkeypatch.setitem(fx.STRATS, "test", lambda g: (sig if g is f else np.zeros(n, bool), np.full(n, stop)))
    return fx.trades(d, f, f | {}, "test", 0.00001)


def test_forex_trade_reaches_two_r_less_the_spread(monkeypatch):
    t, = run(monkeypatch, [1.1] * 75 + [1.13] * 20)
    assert t["status"] == "CLOSED" and t["R"] == pytest.approx(2 - 0.0001 / 0.01) and t["target"] == pytest.approx(1.12)


def test_forex_stop_costs_one_r_and_the_spread(monkeypatch):
    t, = run(monkeypatch, [1.1] * 72 + [1.07] * 20)
    assert t["R"] == pytest.approx(-1.01) and t["p_out"] == pytest.approx(1.09)


def test_forex_sides_and_own_distances(monkeypatch):
    up = [1.1] * 75 + [1.13] * 20
    d = series(up)
    n = len(d)
    f = {"n": n, "dup": np.ones(n, bool), **{a: d[b].values for a, b in (("o", "open"), ("h", "high"), ("l", "low"), ("c", "close"))}}
    fm = {"n": n, "dup": np.ones(n, bool), "o": -f["o"], "h": -f["l"], "l": -f["h"], "c": -f["c"]}
    monkeypatch.setitem(fx.STRATS, "test", lambda g: (np.arange(n) == 70, np.full(n, -9.0)))
    go = lambda **k: fx.trades(d, f, fm, "test", 0.00001, **k)
    buy, = go(only=1, spread=0.0002, sl=0.0050, tp=0.0100)
    sell, = go(only=-1, spread=0.0002, sl=0.0050, tp=0.0100)
    assert buy["target"] == pytest.approx(1.11) and buy["R"] == pytest.approx((0.0100 - 0.0002) / 0.0050)
    assert sell["stop"] == pytest.approx(1.105) and sell["R"] < -1
    monkeypatch.setattr(fx, "meta", lambda: None)
    t, = backtest.in_money([{**buy, "sym": "EURUSD"}], 0.5)
    assert t["pips"] == pytest.approx(98) and t["usd"] == pytest.approx(490)      # half a lot is 5 dollars a pip
    monkeypatch.setattr(fx, "load", lambda sym, tf: series([150.0] * 5) if sym == "USDJPY" else None)
    t, = backtest.in_money([{**buy, "sym": "EURJPY", "p_in": 160.0, "stop": 159.5, "R": 1.0}], 1)
    assert t["pips"] == pytest.approx(50) and t["usd"] == pytest.approx(0.5 * 100_000 / 150)
    assert backtest.report([[{**t, "sym": "EURJPY"}]])["cash"]["net"] == round(t["usd"], 2)


def test_forex_signal_on_the_last_candle_waits_and_a_tiny_stop_is_no_trade(monkeypatch):
    assert run(monkeypatch, [1.1] * 80, at=79)[0]["status"] == "SIGNAL"
    assert run(monkeypatch, [1.1] * 80, stop=1.0999) == []


def test_currency_strength_counts_both_sides():
    rows = [{"group": "Major", "base": "EUR", "quote": "USD", "d1": 1.0}, {"group": "Major", "base": "USD", "quote": "JPY", "d1": 0.5}, {"group": "Metal", "base": "XAU", "quote": "USD", "d1": 9}]
    assert fx.strength(rows, "d1") == {"EUR": 1.0, "USD": -0.25, "JPY": -0.5}


def test_sync_never_starts_a_closed_metatrader(monkeypatch):
    monkeypatch.setattr(fx, "terminal_open", lambda: False)
    monkeypatch.setattr(fx, "PY", fx.HERE / "pairs.json")
    monkeypatch.setattr(fx, "WINE", str(fx.HERE / "pairs.json"))
    monkeypatch.setattr(fx, "_sync", lambda: pytest.fail("started"))
    assert fx.sync()["problem"] == "mt5-closed"


def test_in_docker_metatrader_is_asked_through_the_bridge_and_a_missing_one_is_named(monkeypatch, tmp_path):
    from fastapi.testclient import TestClient
    import mt5_bridge
    monkeypatch.setattr(fx, "ROOT", tmp_path)
    asked = []
    monkeypatch.setattr(mt5_bridge, "desk_runs", lambda: False)
    monkeypatch.setattr(mt5_bridge, "fx", types.SimpleNamespace(ask=lambda *a: (asked.append(a), (b'{"bid": 1.1}', None))[1], sync=lambda: {**dict(open=True, installed=True, synced=5, server="Demo", pairs=9, of=57, problem=None, done=0, total=9), "running": True}, meta=lambda: {"pairs": {"GBPUSD": {}}}, bridge=lambda: {"open": True, "installed": True, "synced": 5, "server": "Demo", "pairs": 9, "of": 57, "running": True, "problem": None, "done": 2, "total": 9}))
    page = TestClient(mt5_bridge.app, base_url="http://127.0.0.1")
    monkeypatch.setattr(fx, "BRIDGE", "http://bridge")
    monkeypatch.setattr(fx, "SYNC", dict(fx.SYNC))
    monkeypatch.setattr(fx.subprocess, "Popen", lambda *a, **k: pytest.fail("a container cannot start MetaTrader's reader"))
    monkeypatch.setattr(fx.urllib.request, "urlopen", lambda url, data, timeout: __import__("io").BytesIO(page.request("GET" if data is None else "POST", url.replace("http://bridge", "")).content))
    assert fx.ask("EURUSD", "5m", "tick") == ('{"bid": 1.1}', None) and fx.fresh("EURUSD", "1m") is None
    assert asked == [("EURUSD", "5m", "tick"), ("EURUSD", "1m")]
    assert fx.bridge()["done"] == 2 and fx.SYNC["running"] and fx.bridge()["synced"] is None         # no candles in this folder
    assert fx.sync()["running"] and page.get("/sync").status_code == 405                    # a link in a web page cannot start a copy
    assert mt5_bridge.beat() == "connected to MetaTrader" and asked[-1] == ("GBPUSD", "5m", "tick")
    assert page.get("/ask?sym=EURUSD&tf=7m").status_code == 422
    assert page.get("/bridge", headers={"host": "evil.example"}).status_code == 400
    monkeypatch.setattr(mt5_bridge, "desk_runs", lambda: True)
    n = len(asked)
    assert page.get("/ask?sym=EURUSD&tf=5m").status_code == 503 and "npm run dev" in mt5_bridge.beat() and len(asked) == n

    def refused(*a, **k):
        raise ConnectionRefusedError
    monkeypatch.setattr(fx.urllib.request, "urlopen", refused)
    assert fx.ask("EURUSD", "5m") == (None, "mt5-bridge-off") and fx.sync()["problem"] == "mt5-bridge-off" and not fx.SYNC["running"]


def copier(monkeypatch, tmp_path, lines, **k):
    """fx._sync with a plain Python script in MetaTrader's place."""
    (tmp_path / "mt5_sync.py").write_text(lines)
    monkeypatch.setattr(fx, "HERE", tmp_path)
    monkeypatch.setattr(fx, "WINE", sys.executable)
    monkeypatch.setattr(fx, "PY", "-u")
    monkeypatch.setattr(fx, "SYNC", {"running": True, "problem": None, "done": 0, "total": 0})
    for a, b in k.items():
        monkeypatch.setattr(fx, a, b)
    fx._sync()
    return fx.SYNC


def test_sync_counts_pairs_and_passes_on_the_reason_it_failed(monkeypatch, tmp_path):
    assert copier(monkeypatch, tmp_path, "print('1/3'); print('2/3')") == {"running": False, "problem": None, "done": 2, "total": 3}
    assert copier(monkeypatch, tmp_path, "import sys; sys.exit('MetaTrader did not answer')")["problem"] == "MetaTrader did not answer"


def test_sync_runs_as_long_as_pairs_arrive_and_stops_when_they_do_not(monkeypatch, tmp_path):
    got = copier(monkeypatch, tmp_path, "import time\nfor i in range(6): print(f'{i}/6'); time.sleep(0.5)", STALLED=2)
    assert got["done"] == 5 and got["problem"] is None
    got = copier(monkeypatch, tmp_path, "import time; print('1/6'); time.sleep(30)", STALLED=1)
    assert got["done"] == 1 and "stopped sending" in got["problem"]


def test_an_open_chart_copies_its_own_pair_and_waits_after_no_answer(monkeypatch, tmp_path):
    (tmp_path / "meta.json").write_text(json.dumps({"synced": 1, "server": "Demo", "pairs": {"EURUSD": {"broker": "EURUSD.x", "digits": 5}}}))
    script = "import sys, json\nfor line in iter(sys.stdin.readline, ''):\n    open(sys.argv[2] + '/asked', 'a').write(line)\n    print('ok')"
    (tmp_path / "mt5_sync.py").write_text(script)
    for a, b in {"HERE": tmp_path, "ROOT": tmp_path, "WINE": sys.executable, "PY": tmp_path / "meta.json", "LIVE": {"proc": None, "timer": None, "retry": 0}, "terminal_open": lambda: True}.items():
        monkeypatch.setattr(fx, a, b)
    # WINE runs PY with the script as argument; here Python runs the script itself.
    real = fx.subprocess.Popen
    monkeypatch.setattr(fx.subprocess, "Popen", lambda cmd, **k: real([cmd[0], "-u", *cmd[2:]], **k))
    assert fx.fresh("GBPUSD", "1m") == "not-synced"
    assert fx.fresh("EURUSD", "1m") is None and fx.fresh("EURUSD", "5m") is None
    proc = fx.LIVE["proc"]
    assert [json.loads(x) for x in (tmp_path / "asked").read_text().splitlines()] == [["EURUSD", "EURUSD.x", "1m"], ["EURUSD", "EURUSD.x", "5m"]]
    fx._idle()
    assert proc.poll() == 0 and fx.LIVE["proc"] is None
    (tmp_path / "mt5_sync.py").write_text("import sys; sys.exit('no')")
    assert fx.fresh("EURUSD", "1m") == "mt5-no-answer" and fx.LIVE["retry"] > 0
    monkeypatch.setattr(fx.subprocess, "Popen", lambda *a, **k: pytest.fail("asked again at once"))
    assert fx.fresh("EURUSD", "1m") == "mt5-no-answer"
    monkeypatch.setattr(fx, "terminal_open", lambda: False)
    assert fx.fresh("EURUSD", "1m") == "mt5-closed"


def test_every_pair_is_saved_as_it_arrives(monkeypatch, tmp_path):
    bar = {"time": 1, "open": 1.0, "high": 1.0, "low": 1.0, "close": 1.0, "tick_volume": 1, "spread": 1}
    def rates(name, *_):
        if name == "EURGBP":
            raise KeyboardInterrupt                                # the copy is stopped at the second pair
        return [bar]
    ns = types.SimpleNamespace
    mt5 = ns(TIMEFRAME_M1=5, TIMEFRAME_M5=6, TIMEFRAME_M15=1, TIMEFRAME_M30=7, TIMEFRAME_H1=2, TIMEFRAME_H4=3, TIMEFRAME_D1=4, initialize=lambda timeout: True, shutdown=lambda: None, symbol_select=lambda n, _: n != "USDTRY",
             copy_rates_from_pos=rates, account_info=lambda: ns(server="Demo"), symbol_info=lambda n: ns(digits=5, trade_contract_size=100000, point=0.00001, spread=1))
    monkeypatch.setitem(sys.modules, "MetaTrader5", mt5)
    monkeypatch.delitem(sys.modules, "mt5_sync", raising=False)
    monkeypatch.setattr("time.sleep", lambda _: None)
    import mt5_sync
    locked = []
    monkeypatch.setattr(mt5_sync.ctypes, "WinDLL", lambda _: ns(CreateProcessW=1, CreateProcessA=2, VirtualProtect=lambda *a: True), raising=False)
    monkeypatch.setattr(mt5_sync.ctypes, "cast", lambda at, _: at)
    monkeypatch.setattr(mt5_sync.ctypes, "memmove", lambda at, code, n: locked.append((at, code)))
    monkeypatch.setattr(mt5, "initialize", lambda timeout: len(locked) == 2)              # never before starting programs is made impossible
    pairs = tmp_path / "pairs.json"
    pairs.write_text(json.dumps([{"sym": s, "group": g, "broker": [s]} for s, g in (("USDTRY", "Exotic"), ("EURGBP", "Cross"), ("EURUSD", "Major"))]))
    with pytest.raises(KeyboardInterrupt):
        mt5_sync.main(str(pairs), str(tmp_path))
    meta = json.loads((tmp_path / "meta.json").read_text())
    assert list(meta["pairs"]) == ["EURUSD"] and meta["absent"] == ["USDTRY"] and (tmp_path / "60m" / "EURUSD.csv").exists()


def test_ai_status_names_the_model_and_never_the_key(monkeypatch):
    monkeypatch.setattr(ai, "settings", lambda: {"session_title_model": "groq:some/model", "GROQ_API_KEY": "secret"})
    monkeypatch.delenv("DESK_AI_MODEL", raising=False)
    monkeypatch.setattr(ai, "listed", lambda url, key: ["some/model"])
    assert ai.status() == {"model": "some/model", "url": "https://api.groq.com", "problem": None}
    monkeypatch.setattr(ai, "listed", lambda url, key: ["another"])
    assert "no longer offers" in ai.status()["problem"]
    monkeypatch.setattr(ai, "settings", lambda: {})
    assert ai.status() == {"model": None, "url": None, "problem": "ai-not-configured"}


def test_statements_grow_against_the_same_quarter_a_year_before(monkeypatch):
    rows = [["quarter", e, "total_revenue", v] for e, v in (("2026-09-30", 120), ("2026-06-30", 90), ("2025-09-30", 100))] + [["quarter", "2026-09-30", "net_income", 5], ["quarter", "2025-09-30", "net_income", -3]]
    monkeypatch.setattr(ai.company, "ask", lambda sql: rows)
    q = ai.company.statements("TCS")["quarter"]
    assert [(x["ends"], x["sales_growth"]) for x in q] == [("2026-09-30", 20.0), ("2026-06-30", None), ("2025-09-30", None)]
    assert q[0]["profit_growth"] is None            # from a loss a percentage says nothing
    assert ai.company.statements("X' OR 1=1") == {"quarter": [], "year": []}


def test_number_check_knows_financial_years_and_lakh_crore():
    known = ai._numbers("2026-03-31 sales 267021 growth 1.4, cap falls 3 lakh crore")
    for good in ("FY26 profit rose 1.4%.", "In FY 2025-26 growth was 1.4%.", "Q2 FY27 growth was 1.4%.", "Sales were 2.67 lakh crore.", "It fell 3 lakh crore."):
        assert ai.grounded(good, known), good
    for bad in ("FY26 profit rose 26%.", "Sales were 4.1 lakh crore.", "Sales were 2.67 crore.", "The target is 900."):
        assert not ai.grounded(bad, known), bad


def test_holding_review_keeps_only_what_the_facts_say_and_is_kept_for_a_week(monkeypatch, tmp_path):
    asked = []

    def model(schema, rules, message):
        asked.append(message)
        return schema(verdict="Sell", summary="Sales grew 20%. It will reach 900.", results="Sales were 120 crore.", news="A fine of 77 crore.", for_it=["Sales grew 20%", "Target 900"], against=["Profit is 5 crore"], watch="A better quarter.")
    monkeypatch.setattr(ai, "SAVED", tmp_path)
    monkeypatch.setattr(ai, "chosen", lambda: ("groq", "m", "secret"))
    monkeypatch.setattr(ai, "ask", model)
    monkeypatch.setattr(ai.screen, "data", lambda: {"rows": [], "day": "2026-12-29", "nifty": {"up": True}})
    monkeypatch.setattr(ai.company, "one", lambda s: None)
    monkeypatch.setattr(ai.company, "statements", lambda s: {"quarter": [{"ends": "2026-09-30", "sales": 120, "profit": 5, "sales_growth": 20.0, "profit_growth": None}], "year": []})
    monkeypatch.setattr(ai, "headlines", lambda s, n: [{"day": "2026-12-20", "title": "Fined 77 crore", "source": "X", "link": "https://x"}])
    r = ai.holding("ZZZ")
    assert (r["summary"], r["for_it"], r["dropped"], r["news"]) == ("Sales grew 20%.", ["Sales grew 20%"], 2, "A fine of 77 crore.")
    assert ai.holding("ZZZ") == r and len(asked) == 1 and "https://x" not in asked[0]
    ai.holding("ZZZ", fresh=True)
    assert len(asked) == 2
    monkeypatch.setattr(ai.company, "statements", lambda s: {"quarter": [], "year": []})
    with pytest.raises(RuntimeError, match="nothing to review"):
        ai.holding("YYY")
    with pytest.raises(RuntimeError):
        ai.holding("../etc")


def test_company_figures_come_from_clickhouse_and_the_rest_from_stockdb(monkeypatch):
    import company

    class Reply:
        __enter__ = lambda s: s
        __exit__ = lambda *a: None
        read = lambda s: json.dumps(["AAA", 20.128, 10, 0.5, 5, None, 16, 3, 1.2, 44, 110, 90, 130]).encode()

    asked = []
    monkeypatch.setenv("CLICKHOUSE_URL", "http://db")
    monkeypatch.setattr(company.urllib.request, "urlopen", lambda req, timeout: asked.append(req.data.decode()) or Reply())
    monkeypatch.setattr(company, "from_stockdb", lambda s: {"roe": 1})
    got = company.many(["AAA", "BBB", "X' OR 1"])
    assert "'AAA','BBB')" in asked[0] and "OR 1" not in asked[0]
    assert got["AAA"] == {"roe": 20.13, "margin": 10, "de": 0.5, "sales_growth": 5, "profit_growth": None, "fpe": 16, "pb": 3, "div_yield": 1.2, "analysts": {"n": 44, "mean": 110, "low": 90, "high": 130}}
    assert got["BBB"] == {"roe": 1}
    monkeypatch.delenv("CLICKHOUSE_URL")
    assert company.one("AAA") == {"roe": 1}


def test_company_columns_match_the_fields():
    import company
    assert len(company.COLUMNS.split(", ")) == len(company.FIELDS) + 4


# ---- own strategies, market, backtest, ICT, sectors

OWN = {"name": "My cross", "market": "fx", "conditions": [{"left": "c", "op": "cross_up", "right": "ema20"}, {"left": "rsi", "op": ">", "right": 50}], "stop": {"kind": "low", "x": 3}}


def test_own_strategies_are_checked_saved_and_removed(tmp_path, monkeypatch):
    monkeypatch.setattr(rules, "FILE", tmp_path / "s.json")
    for bad in ({**OWN, "name": "BOS"}, {**OWN, "conditions": []}, {**OWN, "conditions": [{"left": "c", "op": ">", "right": 5}]}, {**OWN, "conditions": [{"left": "rsi", "op": ">", "right": "c"}]},
                {**OWN, "conditions": [{"left": "__class__", "op": ">", "right": 5}]}, {**OWN, "stop": {"kind": "low", "x": 4}}, {**OWN, "stop": {"kind": "atr", "x": float("nan")}}):
        with pytest.raises(RuntimeError):
            rules.save(bad)
    s = rules.save(OWN)
    rules.save({**OWN, "id": s["id"], "name": "Renamed"})
    assert [x["name"] for x in rules.own()] == ["Renamed"] and "Renamed" in rules.strategies("fx") and "Renamed" not in rules.strategies("swing")
    assert rules.words(rules.own()[0]) == "Close crosses above EMA 20 and RSI 14 is above 50. Stop under the low of 3 candles."
    rules.remove(s["id"])
    assert rules.own() == []


def test_an_own_strategy_fires_on_the_cross_with_its_stop_under_the_lows():
    f = {"n": 4, "c": np.array([1.0, 1, 3, 4]), "ema20": np.array([2.0, 2, 2, 2]), "rsi": np.array([60.0, 60, 60, 60]), "l": np.array([0.9, 0.8, 2.5, 3.5]), "atr": np.ones(4)}
    sig, stop = rules.compile_(OWN)(f)
    assert sig.tolist() == [False, False, True, False] and stop[2] == pytest.approx(0.7)


def test_every_built_in_strategy_has_its_logic_in_words():
    assert [s["name"] for s in rules.listing()["strategies"] if not s["id"] and len(s["logic"]) < 30] == []


def test_a_currency_is_strong_when_it_gains_as_base_and_as_quote():
    rows = [{"base": "EUR", "quote": "USD", "v": 2}, {"base": "USD", "quote": "JPY", "v": -1}, {"base": "USD", "quote": "MXN", "v": 50}]
    assert market.average(rows, lambda r: r["v"]) == {"USD": -1.5, "EUR": 2, "JPY": 1}


def test_a_move_is_measured_against_earlier_moves_only():
    c = np.r_[np.tile([100.0, 101], 40), 110]
    chg, z = market.moves(c, 1, 60)
    assert chg == pytest.approx(110 / 101 * 100 - 100) and z > 5


def test_backtest_report_orders_the_worst_fall_by_the_day_trades_closed():
    t = lambda sym, i, o, r: {"sym": sym, "side": 1, "status": "CLOSED", "t_in": i, "t_out": o, "p_in": 1, "stop": 0.5, "target": 2, "R": r}
    r = backtest.report([[t("AAA", 1, 90 * 86400, -1)] + [t("AAA", 2 + i, (3 + i) * 86400, 1) for i in range(20)], []])
    assert r["summary"]["totR"] == 19 and r["summary"]["dd"] == 1 and r["curve"][-1][1] == 19 and [m for m, _ in r["months"]] == ["1970-01", "1970-04"]


def test_sweep_needs_a_close_back_above_the_low_and_an_uptrend():
    n = 5
    f = {"n": n, "o": np.full(n, 10.0), "h": np.full(n, 11.0), "l": np.array([9.0, 9, 9, 9, 7]), "c": np.array([10.0, 10, 10, 10, 10.5]), "atr": np.ones(n), "day": np.zeros(n, int), "body": np.full(n, 0.5), "rng": np.full(n, 2.0),
         "swl": np.full(n, 8.0), "swh": np.full(n, 20.0)}
    assert ict.fired(f, True) == (["Liquidity sweep"], pytest.approx(6.9))
    assert ict.fired(f, False) is None


def test_baskets_weigh_by_value_at_the_start_and_yearly_returns_are_per_year():
    y = pd.Series([1.0, 1.0], index=pd.to_datetime(["2026-01-01", "2026-12-01"]))
    row = lambda g, m: {"mcap": m, "year": y, "growth": {k: g for k in sectors.PERIODS}}
    rows = [row(2.0, 200), row(1.0, 100)]                  # both were worth 100 at the start
    assert sectors.basket(rows, True)["m1"] == 50 and sectors.basket(rows, False)["m1"] == 50
    assert sectors.basket([row(4.0, 1)], False)["y2"] == 100 and sectors.basket([row(4.0, 1)], False)["y1"] == 300
    young = {**row(2.0, 200), "growth": {k: None for k in sectors.PERIODS}}
    assert sectors.basket([young, young, row(2.0, 1)], True)["y5"] is None          # one of three is not a sector


def test_own_swing_strategy_is_screened(monkeypatch):
    mine = {"name": "Mine", "market": "swing", "conditions": [{"left": "c", "op": ">", "right": "o"}], "stop": {"kind": "bars", "x": 1}}
    monkeypatch.setattr(rules, "own", lambda: [mine, {**mine, "name": "Forex one", "market": "fx"}])
    own = screen._own()
    assert list(own) == ["Mine"]
    n = 260
    f = {"n": n, "o": np.full(n, 100.0), "c": np.full(n, 101.0), "h": np.full(n, 102.0), "l": np.full(n, 99.0), "atr": np.full(n, 1.0)}
    monkeypatch.setattr(screen.S, "STRATS", {})
    assert [(s["strat"], s["kind"], s["past"]) for s in screen.signals(f, {}, "X", own)] == [("Mine", "own", None)]
    short = {k: v[:100] if isinstance(v, np.ndarray) else 100 for k, v in f.items()}
    assert screen.signals(short, {}, "X", own) == []          # under a year of candles only the IPO base is looked for


def walk(seed, n=24_000):
    """Random 5-minute candles over four months, with bursts and ten-day trends, without weekends."""
    r = np.random.default_rng(seed)
    i = pd.date_range("2026-01-05", periods=n * 2, freq="5min", tz="EET")
    i = i[i.day_of_week < 5][:n]
    trend = np.repeat(r.choice([-1, 1], n // 2880 + 1), 2880)[:n] * 1e-5
    c = 1.1 + np.cumsum(r.normal(0, 0.0002, n) * (1 + 3 * (r.random(n) > 0.95)) + trend)
    o = np.r_[c[0], c[:-1]]
    return pd.DataFrame({"open": o, "high": np.maximum(o, c) + r.random(n) * 1e-4, "low": np.minimum(o, c) - r.random(n) * 1e-4, "close": c, "spread": 0.0}, index=i)


def signals(x, name, before=10**9):
    """Every order the setup gave, and every finished trade, up to one candle."""
    orders = [(o["at"], *(o[k] for k in ("entry", "stop", "tp1", "tp2"))) for o in P.SETUPS[name][0](x) if o and o["at"] < before]
    return orders, [(o["at"], f["out"], f["R"]) for o, f in P.run(x, name) if f["status"] == "CLOSED" and f["out"] < before]


def test_the_playbook_never_looks_ahead_and_selling_mirrors_buying():
    count = dict.fromkeys(P.SETUPS, 0)
    for seed in range(6):
        d = walk(seed)
        down = (2.2 - d[["open", "low", "high", "close"]]).set_axis(["open", "high", "low", "close"], axis=1).assign(spread=0.0)
        d.attrs["pip"] = down.attrs["pip"] = 0.00002                                 # small enough for the intraday setup to find room
        whole, part, mirrored = P.build(d, 1, False), P.build(d.iloc[:15001], 1, False), P.build(down, -1, False)
        for name in P.SETUPS:
            for a, b in zip(signals(part, name, 15000), signals(whole, name, 15000)):
                assert len(a) == len(b) and np.allclose(a, b, atol=1e-9), name
            mine, other = signals(whole, name), signals(mirrored, name)
            count[name] += len(mine[0])
            assert [o[0] for o in mine[0]] == [o[0] for o in other[0]], name
            assert np.allclose([o[1:] for o in mine[0]], [np.array(o[1:]) + 2.2 for o in other[0]], atol=1e-8), name
    print(count)
    assert all(v for n, v in count.items() if n.startswith("Sweep")), count
    assert sum(count.values()) > 60 and sum(v > 0 for v in count.values()) >= 6, count


def test_a_sweep_entry_needs_a_larger_level_under_it(monkeypatch):
    x = P.build(walk(0), 1, False)
    frames = (("h4", "4H"), ("d1", "Daily"))
    marks, found = P.levels(x, frames), 0
    for name in (n for n in P.SETUPS if n.startswith("Sweep")):
        for o in P.SETUPS[name][0](x):
            found += 1
            assert " swept at " in o["why"] and any(m[4] in o["why"] for m in marks)
            assert o["stop"] < o["entry"] < o["tp1"] <= o["tp2"] and o["tp2"] - o["entry"] >= P.MIN_R * (o["entry"] - o["stop"]) - 1e-12
    assert found
    x[frames] = []                                                                   # the same candles without any level
    assert not any(P.SETUPS[n][0](x) for n in P.SETUPS if n.startswith("Sweep"))


def test_the_intraday_gap_setup_keeps_to_its_pips_and_its_time():
    found = 0
    for seed in range(4):
        d = walk(seed)
        assert P.fvg_intraday(P.build(d)) == []                                      # without a pip size there is nothing to aim for
        d.attrs["pip"] = pip = 0.00002
        x = P.build(d, 1, False)
        for o in P.fvg_intraday(x):
            found += 1
            assert o["tp1"] - o["entry"] == pytest.approx(50 * pip) and 50 * pip <= o["tp2"] - o["entry"] + 1e-9 <= 100 * pip + 2e-9
            assert o["tp2"] - o["entry"] >= 1.5 * (o["entry"] - o["stop"]) and o["gap"][0] < o["gap"][1] < o["entry"]
            assert o["close_at"] == x["t"][o["at"]] + 300 + 240 * 60
    assert found > 50
    d.attrs["pip"] = 0.01                                                            # a pair that never moves 50 pips
    assert P.fvg_intraday(P.build(d, 1, False)) == []


def test_turning_candles_have_their_names_and_the_low_of_the_whole_pattern():
    o = [10.0, 10, 10, 9, 8, 9.1, 9, 10, 8.4, 8.5]
    c = [10.1, 10, 9, 8, 9.2, 9.0, 9.05, 8.5, 8.5, 9.9]
    h = [10.3, 10.2, 10.1, 9.1, 9.3, 9.2, 9.1, 10.1, 8.6, 10]
    l = [9.8, 9.8, 8.9, 7.9, 7.8, 8.9, 7.9, 8.4, 8.2, 8.45]
    names, low = P.turns({a: np.array(v, float) for a, v in zip("ohlc", (o, h, l, c))})
    assert [(j, n) for j, n in enumerate(names) if n] == [(4, "Bullish engulfing"), (6, "Hammer"), (9, "Morning star")]
    assert [low[4], low[6], low[9]] == [7.8, 7.9, 8.2]
    assert play.words("Hammer at 1H low, 1H broken high", -1) == "Shooting star at 1H high, 1H broken low"


def test_supports_and_resistances_mirror_each_other(monkeypatch):
    monkeypatch.setattr(fx, "meta", lambda: None)
    d = walk(1)
    a, b = (htf.key_levels("EURUSD", {s: P.build(v, s, levels=False) for s in (1, -1)}) for v in (d, (2.2 - d[["open", "low", "high", "close"]]).set_axis(["open", "high", "low", "close"], axis=1).assign(spread=0.0)))
    assert a["trend"] == -b["trend"] and a["zones"] and all(z["side"] * (d["close"].iloc[-1] - (z["lo"] + z["hi"]) / 2) >= -1e-5 for z in a["zones"])
    assert {n for z in a["zones"] for n in z["from"]} and all(z["entry"] is False or z["side"] == a["trend"] for z in a["zones"])
    nearest = lambda k, s: min((z["pips"] for z in k["zones"] if z["side"] == s), default=None)
    assert nearest(a, 1) == pytest.approx(nearest(b, -1), abs=0.2) and nearest(a, -1) == pytest.approx(nearest(b, 1), abs=0.2)


def test_larger_timeframe_levels_and_signals_never_look_ahead_and_selling_mirrors_buying(monkeypatch):
    monkeypatch.setattr(fx, "meta", lambda: None)
    pick = lambda r, tf, end: [(t["at"], t["side"], t["p_in"], t["stop"], t["target"], t["concepts"], t["h1"], t["h4"]) for t in r[tf]["trades"] if t["t_in"] <= end]
    seen = 0
    for seed in range(3):
        d = walk(seed)
        end = int(d.index[15000].timestamp())
        whole, part = htf.of_pair("EURUSD", d), htf.of_pair("EURUSD", d.iloc[:15001])
        turned = htf.of_pair("EURUSD", (2.2 - d[["open", "low", "high", "close"]]).set_axis(["open", "high", "low", "close"], axis=1).assign(spread=0.0))
        for tf in htf.TFS:
            assert pick(whole, tf, end) == pick(part, tf, end)
            mine, other = whole[tf]["trades"], turned[tf]["trades"]
            assert [(t["at"], -t["side"], t["concepts"]) for t in mine] == [(t["at"], t["side"], t["concepts"]) for t in other]
            for kind in ("obs", "fvgs"):
                assert sorted(z["lo"] for z in whole[tf]["read"]["chart"][kind]) == pytest.approx(sorted(2.2 - z["hi"] for z in turned[tf]["read"]["chart"][kind]), abs=2e-5)
            seen += len(mine)
    assert seen > 20


def test_a_gap_is_gone_once_a_candle_closed_inside_it():
    seen = 0
    for seed in range(3):
        for side in (1, -1):
            x = P.build(walk(seed), side, levels=False)
            for tf, (name, *_) in htf.TFS.items():
                k = x[name]
                for z in (z for z in htf._side(x, tf)["zones"] if z["kind"] == "fvg"):
                    middle = int(np.nonzero(x["t"][k["first"]] == z["time"])[0][0])
                    assert (k["c"][middle + 2:int(k["done"][-1])] >= z["hi"]).all()
                    seen += 1
    assert seen


def test_a_wick_through_a_swing_neither_breaks_it_nor_replaces_it():
    """Gold, 11 to 16 December 2026: a wick under the swing low, then a close under it. That close is the break."""
    c = [20, 19, 17, 14, 16, 18, 15, 13.5, 12, 14, 15, 11]
    h = [21, 20.5, 19.5, 17.5, 17, 19, 18.5, 15.5, 14, 14.5, 16, 15.5]
    l = [19, 18.5, 16.5, 13, 13.8, 15.5, 14.5, 12.5, 11.8, 11.9, 13.5, 10.5]        # candle 3 is the swing low; candle 7 only its wick is lower
    k = {a: np.array(v, float) for a, v in (("h", h), ("l", l), ("c", c))}
    s = htf.P._structure(k)
    assert [(j, int(s["of"][j]), bool(s["bos"][j]), int(s["trend"][j])) for j in range(1, 12) if s["trend"][j] and not s["ago"][j]] == [(8, 3, True, -1), (11, 8, True, -1)]
    assert s["hi"][8] == 19 and s["lo"][8] == 11.8                                   # the range runs from the high between the swing low and its break
    up = htf.P._structure({"h": -k["l"], "l": -k["h"], "c": -k["c"]})
    assert [(j, int(up["of"][j])) for j in range(1, 12) if up["trend"][j] and not up["ago"][j]] == [(8, 3), (11, 8)]


def test_an_order_block_is_the_last_falling_candle_and_a_close_through_it_ends_it():
    o = [10, 11, 10.5, 9, 10, 12, 13]
    c = [11, 10.5, 9, 10, 12, 13, 14]
    k = {"o": np.array(o, float), "c": np.array(c, float), "h": np.maximum(o, c) + 0.1, "l": np.minimum(o, c) - 0.1, "s": {"breaks": [(5, 0, 3)]}, "closed": 7}
    assert ("ob", 8.9, 10.6, 2, 5) in [(a, round(b, 6), round(d, 6), e, f) for a, b, d, e, f in P.zones({}, k)]
    assert not [z for z in P.zones({}, {**k, "closed": 5}) if z[0] == "ob"]      # not before the candle that broke the structure has closed


def idea(bars, side=1, spread=0.0, **k):
    """follow() on hand-made candles (open, high, low, close) after the signal candle: a limit at 100, stop 99, exits 101 and 103."""
    b = np.array([(100.5,) * 4, *bars], float)
    if side < 0:
        b = -b[:, [0, 2, 1, 3]]
    x = {**dict(zip("ohlc", b.T)), "sp": np.full(len(b), spread), "t": np.arange(len(b)) * 300, "n": len(b), "side": side}
    return P.follow(x, {"at": 0, "entry": side * 100, "stop": side * 100 - 1, "tp1": side * 100 + 1, "tp2": side * 100 + 3, "limit": True, "dead": None, "lost": None, "ends": 3000, "close_at": None, "even": False, **k})


def test_playbook_trade_takes_half_at_the_first_exit_and_pays_the_spread():
    fill = (100.4, 100.4, 99.9, 100.2)
    assert idea([fill, (100.2, 101.2, 100, 101), (101, 103.5, 101, 103)])["R"] == pytest.approx(0.5 * 1 + 0.5 * 3)
    assert idea([fill, (100.2, 101.2, 100, 101), (101, 101, 98.9, 99)])["R"] == pytest.approx(0)
    assert idea([fill, (100.2, 101.2, 100, 101), (101, 101, 98.9, 99)], even=True)["R"] == pytest.approx(0.5)       # the stop moved to the entry
    assert idea([fill, (100.2, 104, 98, 103)])["R"] == pytest.approx(-1)          # both in one candle: the stop counts
    assert idea([fill, (98, 98.5, 97, 98)])["R"] == pytest.approx(-2)             # gapped through the stop
    assert idea([(100.4, 101.1, 100.2, 101), fill]) is None                       # the move left before the entry
    assert idea([(100.4, 100.4, 100.1, 100.2)])["status"] == "PENDING"
    assert idea([(100.4, 100.4, 99.95, 100.2)], spread=0.1)["status"] == "PENDING"        # buying costs the spread: 99.95 is 100.05 to a buyer
    assert idea([fill, (100.2, 100.3, 100, 100)], close_at=600)["how"] == "time"
    sale = [(99.6, 100.1, 99.6, 99.8), (99.8, 100, 98.95, 99)]                    # a sale at 100, first exit at 99
    assert idea(sale, side=-1)["half"] and not idea(sale, side=-1, spread=0.1)["half"]       # closing a sale costs the spread


def test_playbook_history_is_copied_once_and_then_only_grows(monkeypatch, tmp_path):
    kinds = [("time", "i8"), ("open", "f8"), ("high", "f8"), ("low", "f8"), ("close", "f8"), ("tick_volume", "u8"), ("spread", "i4")]
    now, asked = [10], []

    def rates(name, frame, first, count):
        asked.append(count)
        return np.array([(t * 300, 1.1, 1.2, 1.0, 1.15, 7, 9) for t in range(max(1, now[0] - count + 1), now[0] + 1)], kinds)
    monkeypatch.setitem(sys.modules, "MetaTrader5", types.SimpleNamespace(TIMEFRAME_M1=5, TIMEFRAME_M5=6, TIMEFRAME_M15=1, TIMEFRAME_M30=7, TIMEFRAME_H1=2, TIMEFRAME_H4=3, TIMEFRAME_D1=4, copy_rates_from_pos=rates))
    monkeypatch.delitem(sys.modules, "mt5_sync", raising=False)
    import mt5_sync
    monkeypatch.setattr(mt5_sync.time, "sleep", lambda s: None)
    file = tmp_path / "play" / "EURUSD.csv"
    times = lambda: pd.read_csv(file)["time"].tolist()
    assert mt5_sync.history("EURUSD", "x", str(tmp_path)) and times() == [t * 300 for t in range(1, 10)]       # the open candle is left out
    now[0] = 12
    mt5_sync.history("EURUSD", "x", str(tmp_path))
    mt5_sync.history("EURUSD", "x", str(tmp_path))
    assert times() == [t * 300 for t in range(1, 12)] and asked[-1] == 1000
    now[0] = 5000                                 # longer away than the short copy reaches: all of it again, without a hole
    mt5_sync.history("EURUSD", "x", str(tmp_path))
    assert np.all(np.diff(times()) == 300) and times()[-1] == 4999 * 300
    with open(file, "a") as f:
        f.write("15000,1.1,1")                    # a copy that was cut off
    mt5_sync.history("EURUSD", "x", str(tmp_path))
    assert np.all(np.diff(times()) == 300)


def test_playbook_setups_are_in_the_strategy_book_with_their_logic():
    rows = [r for r in rules.listing()["strategies"] if r.get("playbook")]
    assert "zone = " in next(r["code"] for r in rows if r["name"] == "Unicorn") and "PULLBACK" in next(r["code"] for r in rows if r["name"] == "Sweep OTE")
    assert len(rows) == 14 and all(len(r["logic"]) > 60 and r["code"] for r in rows)


def test_a_closed_metatrader_is_asked_once_per_candle(monkeypatch):
    asked = []
    monkeypatch.setattr(play.fx, "ask", lambda *a: (asked.append(a), (None, "mt5-closed"))[1])
    monkeypatch.setattr(play, "STATE", {**play.STATE, "at": None, "running": False, "problem": None})
    monkeypatch.setattr(play.threading, "Thread", lambda target, daemon: types.SimpleNamespace(start=target))
    assert play.update() is False and play.STATE["problem"] == "mt5-closed"
    play.update()
    assert len(asked) == 1


def scanned(sym):
    return {"sym": sym}


def test_favourites_are_saved_and_scanned_while_the_other_pairs_are_still_copied(monkeypatch, tmp_path):
    import importlib.util
    from fastapi.testclient import TestClient
    spec = importlib.util.spec_from_file_location("desk_app", fx.HERE / "app.py")         # Market Lab has an app.py too
    app = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(app)
    monkeypatch.setattr(fx, "ROOT", tmp_path)
    page = TestClient(app.app)
    assert page.get("/api/fx/favourites").json()["list"] is None                # never saved is not the same as none
    assert page.post("/api/fx/favourites", json={"list": ["XAUUSD", "NOPAIR", "XAUUSD", "GBPUSD"]}).json()["list"] == ["XAUUSD", "GBPUSD"]
    assert page.get("/api/fx/favourites").json()["list"] == ["XAUUSD", "GBPUSD"]
    assert set(play.order()[:2]) == {"XAUUSD", "GBPUSD"} and sorted(play.order()) == sorted(play.SYMS)
    (tmp_path / "play").mkdir()
    for s in ("EURUSD", "GBPUSD", "XAUUSD"):
        play.path(s).write_text("x")

    class Pool:                                                                  # the same process: what is scanned counts here
        def __init__(self, n): pass
        def __enter__(self): return self
        def __exit__(self, *a): pass
        def map(self, f, xs, chunksize): return map(f, xs)
    monkeypatch.setattr(play, "ProcessPoolExecutor", Pool)
    monkeypatch.setattr(play, "update", lambda: None)
    look = lambda cache: (lambda more, rows: (more, {r["sym"] for r in rows}))(*play.rescan(cache, play.threading.Lock(), scanned))
    cache = {}
    monkeypatch.setattr(play, "STATE", {"running": True, "copied": {"XAUUSD"}})
    assert look(cache) == (True, {"XAUUSD"})                                     # GBPUSD may be half written
    play.STATE["copied"].add("GBPUSD")
    assert look(cache) == (True, {"XAUUSD", "GBPUSD"}) and look(cache)[0]
    play.STATE["running"] = False
    assert look(cache) == (False, {"XAUUSD", "GBPUSD", "EURUSD"})
    assert look({}) == (True, {"XAUUSD", "GBPUSD"})                              # the first look: favourites at once, more to come


def test_strength_is_the_one_hour_and_four_hour_direction_against_the_side():
    words = lambda side: [play.word({"side": side, "h1": h1, "h4": h4}) for h1, h4 in ((1, 1), (1, -1), (0, 1), (0, 0), (-1, -1))]
    assert words(1) == ["Strong", "Medium", "Medium", "Weak", "Weak"] and words(-1) == ["Weak", "Medium", "Weak", "Weak", "Strong"]
    assert play.strength({"side": -1, "h1": -1, "h4": 0}, {"summary": {"n": 40, "avgR": -0.2}}) == {"word": "Medium", "h1": -1, "h4": 0, "n": 40, "avgR": -0.2}
    d = walk(0)
    up, down = P.build(d, 1, levels=False), P.build(d, -1, levels=False)
    seen = [play.direction(up, i) for i in range(0, len(d), 500)]
    assert seen == [play.direction(down, i) for i in range(0, len(d), 500)] and {s["h1"] for s in seen} >= {1, -1}       # the same from either side


def test_a_pip_is_worth_the_pairs_own_dollars(monkeypatch):
    monkeypatch.setattr(fx, "meta", lambda: None)
    monkeypatch.setattr(fx, "load", lambda sym, tf: pd.DataFrame({"close": [150.0]}, index=pd.DatetimeIndex(["2026-01-01"], tz=fx.SERVER_TZ)) if sym == "USDJPY" else None)
    assert [fx.pip_usd(s) for s in ("EURUSD", "XAUUSD", "USDJPY", "USDCHF")] == [10, 10, 6.6667, None]


def test_the_reader_finds_wine_under_its_old_and_new_name(monkeypatch, tmp_path):
    monkeypatch.setattr(fx, "WINE", str(tmp_path / "wine64"))
    assert fx.wine() is None
    (tmp_path / "wine").touch()
    assert fx.wine() == str(tmp_path / "wine")
    (tmp_path / "wine64").touch()
    assert fx.wine() == str(tmp_path / "wine64")


def test_a_sale_is_described_upside_down():
    assert play.words("previous day's low swept, close through the gap of the fall", -1) == "previous day's high swept, close through the gap of the rise"
    assert play.words("equal lows swept", 1) == "equal lows swept"


def test_forex_stage_counts_the_same_hours_and_turns_the_second_currency_round():
    i = pd.date_range("2026-11-02", periods=96 * 21, freq="15min", tz=fx.SERVER_TZ)
    d = pd.DataFrame({"open": 1.0, "close": 1.0, "volume": 10.0}, index=i).iloc[: 96 * 20 + 8]
    d.iloc[-8:, 2] = 20
    d.iloc[-1, 1] = 0.9
    f = stage.flow(d, np.asarray(d.index.date), d.index[-1].date())
    assert f["rel"] == 2 and f["total"] == 160 and f["net"] == 120 and f["bars"][0][0] == 15
    row = lambda sym, pct, begin=5: {"sym": sym, "groups": [sym[:3], sym[3:]], "base": sym[:3], "quote": sym[3:], "pct": pct, "from_open": pct, "disp": pct, "begin": begin, "minute": 60, **{k: None for k in ("ltp", "path", "bars", "read", "digits")}}
    b = stage.shape([row("EURUSD", 1), row("USDJPY", -1), row("GBPUSD", 2), row("USDCHF", 3, begin=1)], {"EURUSD": {"rsi": 55}})
    assert b["bull"] == ["GBPUSD", "EURUSD"] and b["bear"] == ["USDJPY"] and b["late"] == ["USDCHF"]
    usd = next(s for s in b["sectors"] if s["name"] == "USD")
    assert usd["up"] == 0 and usd["down"] == 3 and next(r for r in b["stocks"] if r["sym"] == "EURUSD")["more"]["rsi"] == 55


def test_buy_setups_of_pairs_are_those_of_the_favourites_once_there_are_any(monkeypatch):
    found = [{"sym": s, "concepts": ["Order block"]} for s in ("EURUSD", "USDHUF")]
    monkeypatch.setattr(ict, "_cache", {"fx": ("k", found)})
    monkeypatch.setattr(fx, "meta", lambda: {"synced": "k"})
    look = lambda favs: (monkeypatch.setattr(fx, "favourites", lambda: favs), ict.setups("fx"))[1]
    assert [s["sym"] for s in look(["EURUSD", "XAUUSD"])["setups"]] == ["EURUSD"] and look(["EURUSD"])["favourites"]
    assert look(["XAUUSD"])["setups"] == []
    for none in (None, []):
        assert len(look(none)["setups"]) == 2 and not look(none)["favourites"]


def test_a_sent_buy_is_followed_from_the_first_open_after_it():
    t = np.arange(5) * 900
    x = lambda o, h, l, c, sp=0.0: (t, *(np.array(v, float) for v in (o, h, l, c)), np.full(5, sp))
    flat = [100] * 5
    look = lambda candles, since=900: track.follow_buy(candles, since, 90, 120)
    up = x(flat, [130, 105, 121, 100, 100], [80, 95, 95, 95, 95], [100, 101, 119, 100, 100])
    assert look(up) == {"status": "target", "fill": 100, "r": 2.0, "exit": 120, "endedAt": 1800}          # what came before the message does not count
    assert look(x(flat, [105, 105, 125, 100, 100], [95, 95, 85, 95, 95], flat))["status"] == "stop"    # both in one candle
    assert look(x([100, 100, 80, 100, 100], [105] * 5, [95, 95, 79, 95, 95], flat))["r"] == -2         # a gap through the stop
    assert look(x(flat, [105] * 5, [95] * 5, [100, 100, 100, 100, 104], 1.0))["r"] == pytest.approx(3 / 11)   # active, less the spread
    assert look(x(flat, [105] * 5, [95] * 5, flat, 25.0))["status"] == "missed"
    assert look(up, 9999)["status"] == "waiting"


def test_a_sent_idea_is_found_again_and_follows_the_playbooks_rules(monkeypatch):
    ideas = [{"at": 1, "entry": -1.30}, {"at": 1, "entry": -1.20}, {"at": 2, "entry": -1.20}]
    monkeypatch.setitem(P.SETUPS, "Unicorn", (lambda x: [None, *ideas], ""))
    seen = []
    monkeypatch.setattr(P, "follow", lambda x, o: (seen.append(o), {"status": "CLOSED", "how": "time", "R": -0.4, "fill": -1.2, "px": -1.21, "out": 3})[1])
    x, s = {"t": np.arange(5) * 300}, {"strat": "Unicorn", "side": -1, "entry": 1.2001, "at": 600}
    assert track.follow_idea(x, s) == {"status": "closed", "fill": 1.2, "r": -0.4, "exit": 1.21, "endedAt": 900} and seen == [ideas[1]]
    assert track.follow_idea(x, {**s, "at": 5}) == {"status": "unknown"}
    monkeypatch.setattr(P, "follow", lambda x, o: None)
    assert track.follow_idea(x, s) == {"status": "cancelled"}


def test_an_alert_without_candles_is_unknown_and_does_not_stop_the_others(monkeypatch):
    monkeypatch.setattr(track.fx, "load", lambda sym, tf: None)
    monkeypatch.setattr(track.B, "load", lambda sym, tf: pd.DataFrame({"open": [100.0], "high": [130.0], "low": [99.0], "close": [125.0]}, index=[pd.Timestamp("2026-12-30")]))
    base = {"side": 1, "ts": pd.Timestamp("2026-12-29 16:05", tz="Asia/Kolkata").timestamp(), "entry": 100, "stop": 90, "target": 120, "strat": None, "at": None}
    got = track.results([{**base, "id": "a", "kind": "ict_fx", "sym": "EURUSD"}, {**base, "id": "b", "kind": "ict_swing", "sym": "TCS"}])["results"]
    assert got["a"]["status"] == "unknown" and (got["b"]["status"], got["b"]["r"]) == ("target", 2.0)
    assert pd.Timestamp(got["b"]["endedAt"], unit="s", tz="Asia/Kolkata").strftime("%d %H:%M") == "30 09:15"


def test_news_scan_keeps_what_the_headlines_say_and_saves_it(monkeypatch, tmp_path):
    heads = [{"time": "2026-12-29T10:00:00+00:00", "title": t, "source": "X", "link": f"https://{i}", "tag": "NEWS"} for i, t in enumerate(("HAL wins 6,200 crore order", "Jet order for HAL", "HAL plant fined"))]
    item = lambda ids, why, weight="Low": {"ids": ids, "effect": "Good", "weight": weight, "kind": "Order", "why": why}
    asked, searched = [], []

    def model(schema, rules, message):
        asked.append(message)
        return schema(mood="Good", summary="Orders lead. It may reach 9000.", items=[item([1, 2, 99], "An order of 6,200 crore."), item([2], "Again."), item([3], "Costs 900 crore.", "High"), item([0, -1], "Nothing.")])
    monkeypatch.setattr(newsscan, "SAVED", tmp_path)
    monkeypatch.setattr(newsscan.news, "search", lambda q, days, limit: searched.append(q) or heads)
    monkeypatch.setattr(ai, "chosen", lambda: ("groq", "m", "secret"))
    monkeypatch.setattr(ai, "ask", model)
    monkeypatch.setattr(newsscan.screen, "data", lambda: {"rows": [{"sym": "HAL", "name": "Hindustan Aeronautics Limited", "close": 4500, "chg": 1.0, "m1": 2.0}], "day": "2026-12-29"})
    assert newsscan.scan("HAL", 30) == {"time": None} and not asked
    r = newsscan.scan("HAL", 30, run=True)
    assert searched == ['"Hindustan Aeronautics" OR HAL']
    assert [(len(x["heads"]), x["why"]) for x in r["items"]] == [(1, ""), (2, "An order of 6,200 crore.")]
    assert r["summary"] == "Orders lead." and r["price"]["close"] == 4500 and newsscan.scan("HAL", 30) == r
    newsscan.scan("HAL", 30, run=True)              # within ten minutes: the same answer, no second call
    assert len(asked) == 1
    monkeypatch.setattr(newsscan.news, "search", lambda q, days, limit: [])
    with pytest.raises(RuntimeError, match="No headlines"):
        newsscan.scan("HAL", 7, run=True)
    with pytest.raises(RuntimeError, match="Unknown"):
        newsscan.scan("../etc", 7)


def bars15(closes):
    c = np.array(closes, float)
    o = np.r_[c[0], c[:-1]]
    return pd.DataFrame({"t": np.arange(len(c)) * 900, "o": o, "h": np.maximum(o, c) + 0.1, "l": np.minimum(o, c) - 0.1, "c": c, "last": np.arange(len(c)) * 900 + 840})


def test_ema_40_75_cross_is_fresh_holds_and_mirrors():
    fall = np.linspace(130, 100, 300)
    d = bars15(np.r_[fall, 100 + np.arange(1, 60) * 0.4])
    up = next(i for i in range(301, len(d) + 1) if cross15.crosses(d.iloc[:i]))
    x = cross15.crosses(d.iloc[:up])
    assert (x["side"], x["ago"]) == (1, 0) and x["stop"] < d["l"].iloc[up - 20:up].min() and x["target"] - x["entry"] == pytest.approx(2 * (x["entry"] - x["stop"]), abs=0.02)
    later = cross15.crosses(d.iloc[:up + 5])
    assert later["ago"] == 5 and later["at"] == x["at"] and later["entry"] == d["o"].iloc[up]
    assert cross15.crosses(d.iloc[:up + 5], fresh=5) is None
    m = d.assign(o=300 - d["o"], h=300 - d["l"], l=300 - d["h"], c=300 - d["c"])
    y = cross15.crosses(m.iloc[:up])
    assert y["side"] == -1 and y["stop"] == pytest.approx(300 - x["stop"], abs=0.01)
    hit = d.iloc[:up + 3].copy()
    hit.loc[hit.index[-1], "l"] = x["stop"] - 1
    assert cross15.crosses(hit) is None
    assert cross15.crosses(d.iloc[100:up]) is None                      # too few candles


def test_a_forming_15_minute_candle_does_not_count():
    d = bars15([1, 2, 3])
    assert len(cross15.finished(d.assign(last=[840, 1740, 2300]), 2400)) == 2       # its last minutes are not saved
    assert len(cross15.finished(d, 2700)) == 3
    assert len(cross15.finished(d.assign(last=[840, 1740, 2300]), 3300)) == 3       # they are not coming any more


def test_the_chart_draws_the_averages_each_rule_reads():
    """src/lib/chart/strategyAverages.json against the source of the rules."""
    import inspect
    import re
    from lab import strategies, swing

    def read(fn, mod, seen):
        if fn in seen:
            return set()
        seen.add(fn)
        src = inspect.getsource(fn)
        got = set(re.findall(r'f\["((?:ema|sma)\d+|uptrend)"\]', src)) | {f"ema{n}" for n in re.findall(r"ema\([^()]*, (\d+)\)", src)}
        for name in re.findall(r"\b([a-z_]\w+)\(f", src):
            if inspect.isfunction(getattr(mod, name, None)):
                got |= read(getattr(mod, name), mod, seen)
        return got

    def averages(fn, mod):
        got = read(fn, mod, set())
        if "uptrend" in got:
            got = got - {"uptrend"} | set(re.findall(r"(?:ema|sma)\d+", next(x for x in inspect.getsource(swing.features).splitlines() if 'f["uptrend"]' in x)))
        return [f"{k[:3].upper()} {k[3:]}" for k in sorted(got, key=lambda k: int(k[3:]))]

    want = {"intraday": {n: averages(fn, strategies) for n, fn in strategies.STRATEGIES.items()}, "swing": {n: averages(fn, swing) for n, (fn, _) in swing.STRATS.items()}}
    assert want["intraday"]["EMA 40/75 cross"] == ["EMA 40", "EMA 75"]
    assert json.loads((Path(__file__).parents[2] / "src/lib/chart/strategyAverages.json").read_text()) == want


# ---- every strategy on one pair, with the user's own stop

def test_a_trailing_stop_follows_from_the_next_candle_only():
    bars = {"o": [100, 100, 101, 103, 103], "h": [100, 100.5, 103, 104, 103.5], "l": [100, 99.5, 100.9, 101.5, 101], "c": [100, 100.4, 102.9, 103, 101]}
    g = {"n": 5, **{k: np.array(v, float) for k, v in bars.items()}}
    go = lambda **k: fx.simulate(g, np.arange(5) == 0, np.full(5, 98.0), np.arange(5), 1, lambda i, e: 0, 10, 10, warm=0, **k)[0]
    assert go()["status"] == "OPEN"
    t = go(trail=np.full(5, 2.0))                 # 103 - 2 holds against the 101.5 of the next candle; then 104 - 2 is hit
    assert (t["days"], t["p_out"], t["R"], t["stop"]) == (4, 102.0, 1.0, 98.0)
    g["l"][4], g["o"][4] = 99, 101
    assert go(trail="entry")["p_out"] == 100      # it was 1R ahead, so it ends without a loss
    g["h"][2:4] = 101.9
    assert go(trail="entry")["status"] == "OPEN"  # it never was


def test_playbook_trades_take_the_users_stop_and_trail(monkeypatch):
    bars = [(100.4, 100.4, 99.9, 100.2), (100.2, 100.9, 100, 100.5), (100.5, 100.5, 99.4, 99.5), (99.5, 99.6, 98, 98)]
    assert idea(bars)["R"] == pytest.approx(-1)
    with monkeypatch.context() as m:
        m.setattr(P, "follow", lambda *a: a)
        x, o = idea(bars)
    n = x["n"]
    near = P.follow(x, o, sl=np.full(n, 0.5))
    assert near["px"] == pytest.approx(99.5) and near["r"] == pytest.approx(0.5) and near["R"] == pytest.approx(-1)
    kept = P.follow(x, o, trail=np.full(n, 0.6))
    assert kept["px"] == pytest.approx(100.3) and kept["r"] == pytest.approx(1)       # 0.6 under the 100.9 of the candle before
    assert P.follow(x, o, sl=np.full(n, 0.5), trail="entry")["px"] == pytest.approx(100)


def test_a_loss_in_dollars_becomes_a_distance_with_the_lots(monkeypatch):
    monkeypatch.setattr(fx, "meta", lambda: None)
    ts = np.array([1_790_000_000, 1_790_000_060])
    assert bench.distance("EURUSD", ts, 20, "pips", 5) == pytest.approx([0.0020] * 2)
    assert bench.distance("EURUSD", ts, 10, "usd", 0.1) == pytest.approx([0.0010] * 2)        # 10 pips at a dollar each
    q = {"sl": 0, "unit": "usd", "trail": "atr", "by": 3.0, "lots": 0.1}
    sl, trail = bench.exits("EURUSD", ts, np.array([1.0, 2.0]), q)
    assert sl is None and trail.tolist() == [3, 6]
    assert bench.exits("EURUSD", ts, np.ones(2), {**q, "trail": "pips"})[1] == pytest.approx([0.0003] * 2)


def test_the_two_years_are_copied_again_only_when_a_day_old(monkeypatch, tmp_path):
    asked = []
    monkeypatch.setattr(fx, "ROOT", tmp_path)
    monkeypatch.setattr(fx, "ask", lambda *a: (asked.append(a), (None, "mt5-closed"))[1])
    with pytest.raises(RuntimeError, match="Open MetaTrader 5"):
        bench.fresh("EURUSD", "1m")
    p = bench.file("EURUSD", "1m")
    p.parent.mkdir(parents=True)
    p.write_text("time\n")
    assert bench.fresh("EURUSD", "1m") is None and asked == [("EURUSD", "1m", "long")]
    os.utime(p, (1, 1))
    assert bench.fresh("EURUSD", "1m") == "mt5-closed"        # the old ones still serve


def test_a_row_of_the_comparison_can_be_sent():
    t = {"status": "CLOSED", "side": 1, "sym": "EURUSD", "t_in": 1, "t_out": 90_000, "R": np.float64(2), "usd": np.float64(5), "pips": np.float64(50)}
    r = json.loads(json.dumps(bench.row("x", [t, {**t, "R": np.float64(-1), "usd": np.float64(-3)}, {"status": "OPEN"}])))
    assert (r["n"], r["won"], r["lost"], r["open"], r["usd"], r["worst"]) == (2, 1, 1, 1, 2, -3)
