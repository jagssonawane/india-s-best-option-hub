import { describe, expect, it } from "vitest";
import { playbookText, scanNotes, signalText } from "../scanReport.mjs";
import { alertView, optionChartUrl, telegramHtml, visible } from "./alertView.mjs";

const levels = { r1: 101, r2: 102, r3: 110, s1: 99, s2: 95, s3: 90 };
const row = (o) => ({ scanner: "r1r3", symbol: "M&M", status: "signal", note: "", levels, last: 104, vwap: 103, entry: 104, stop: 102, signalAt: 600, partial: null, partialAt: null, endedAt: null, exit: null, best: 104, resultPct: 0, checks: { a: [true], b: [false], c: [true] }, ...o });
const items = (type, message, title = "T") => alertView({ type, title, message }).rows.flatMap((r) => ("item" in r ? [r.item] : []));
const read = (e, time) => visible(telegramHtml(e, time)).replaceAll("\u00a0", " ");

describe("alertView", () => {
  // The texts come from scanReport.mjs itself: a change of wording there has to be understood here.
  it("understands the signals of both scanners", () => {
    const options = new Map([["r1r3:M&M", { strike: 105, type: "CE" }]]);
    expect(items("scan_r1r3_signals", signalText([row()], options))).toEqual([
      { symbol: "M&M", lead: "Buy 104.00 at 10:00", tone: "up", notes: [], facts: [["Stop", "102.00 (−1.9%)"], ["Target", "110.00 (+5.8%)"], ["Checks", "2 of 3"], ["Option", "105 CE"]] },
    ]);
    expect(items("scan_fire_signals", signalText([row({ scanner: "fire", entry: 98 })], new Map()))[0]).toMatchObject({ lead: "Sell 98.00 at 10:00", tone: "down", facts: [["Goal S2", "95.00 (−3.1%)"], ["Goal S3", "90.00 (−8.2%)"]] });
  });

  it("links the picked option in every message of its stock", () => {
    const options = [{ symbol: "BAJAJ-AUTO", strike: 72.5, type: "PE", expiry: "2027-01-05" }, { symbol: "M&M", strike: 3600, type: "CE", expiry: "2027-01-25" }];
    expect(optionChartUrl(options[0])).toBe("https://www.tradingview.com/chart/?symbol=NSE%3ABAJAJ_AUTO270105P72.5&interval=15");
    for (const [type, message] of [["scan_r1r3_signals", "M&M 104.00 at 10:00, stop 102.00, R3 110.00, checks 2 of 3, 3600 CE"], ["scan_r1r3_outcomes", "Stop hit: M&M 102.00, −1.9% since the signal at 104.00"]]) {
      const [item] = alertView({ type, title: "T", message, options }).rows.map((r) => r.item);
      expect(item.facts.filter((f) => f[0] === "Option")).toEqual([["Option", "3600 CE 25 Jan", "https://www.tradingview.com/chart/?symbol=NSE%3AM%26M270125C3600&interval=15"]]);
      expect(telegramHtml({ type, title: "T", message, options })).toContain('<a href="https://www.tradingview.com/chart/?symbol=NSE%3AM%26M270125C3600&amp;interval=15">3600\u00a0CE\u00a025\u00a0Jan</a>');
    }
  });

  it("understands every follow-up and warning", () => {
    const rows = [
      row({ status: "stopped", exit: 102, endedAt: 700 }), row({ status: "target", exit: 110, endedAt: 700 }), row({ partial: 110, partialAt: 700 }),
      row({ status: "target", partial: 110, partialAt: 700, exit: 108, endedAt: 710 }), row({ status: "invalid", endedAt: 700, note: "Back under the VWAP" }),
      row({ status: "skipped", entry: null }), row({ status: "watching", last: 101.9, vwap: 100, entry: null }), row({ last: 101 }), row({ last: 108 }),
      ...[{ best: 89 }, { last: 100, vwap: 99.5 }, { last: 96, best: 96 }].map((o) => row({ scanner: "fire", entry: 98, last: 91, vwap: 97, ...o })),
    ];
    const notes = rows.flatMap(scanNotes);
    expect(notes.length).toBeGreaterThan(12);
    for (const n of notes) expect([n.text, items(`scan_r1r3_${n.type}`, n.text)[0]?.symbol]).toEqual([n.text, "M&M"]);
    expect(items("scan_r1r3_outcomes", notes[0].text)[0]).toMatchObject({ lead: "Stop hit", tone: "down", facts: [["Price", "102.00"], ["Signal", "104.00"], ["Move since", "−1.9%"]] });
  });

  it("puts a forex idea in order, its warning first", () => {
    const idea = { side: 1, order: "limit", entry: 1.1, stop: 1.099, tp1: 1.101, tp2: 1.103, rr: 3, pips: 10, pip_usd: 10, digits: 5, ends: 0, why: "gap", strength: { word: "Strong", h1: 1, h4: 1 }, past: null, news: { at: 0, title: "CPI" } };
    const { rows } = alertView({ type: "scan_playbook", title: "EURUSD buy, Unicorn", message: playbookText(idea) });
    expect(rows[0].text).toMatch(/^Stand aside: US news/);
    expect(rows[1].item).toMatchObject({ lead: "Buy limit 1.10000", notes: ["Why: gap"] });
    expect(rows[1].item.facts).toContainEqual(["Stop", "1.09900 (10 pips)"]);
  });

  it("gathers what happened to one sector and leaves unknown lines alone", () => {
    const message = "Sector rotation:\nPharma: Leading to Weakening (daily)\nPharma: score below 70, now 68 (daily)\nStrongest: Auto 70\n\nFinished backtests:\nA: 3 trades";
    expect(read({ type: "scan_evening", title: "Evening update", message })).toBe("Evening update\n\nSector rotation\nPharma Leading → Weakening; score 68, below 70\n\nStrongest: Auto 70\n\nFinished backtests\nA: 3 trades");
    expect(alertView({ title: "x", message: "TCS 1.00, stop 2.00" }).rows).toEqual([{ text: "TCS 1.00, stop 2.00" }]);
  });
});

describe("telegramHtml", () => {
  it("writes the time once and escapes what a person typed", () => {
    expect(telegramHtml({ title: "A <b> & M&M", message: "1 < 2" }, "12:02")).toBe("<b>A &lt;b&gt; &amp; M&amp;M</b> · 12:02\n\n1 &lt; 2");
    expect(read({ type: "scan_r1r3_update", title: "X: update 13:00", message: "1 running, 0 watching" }, "13:01")).toBe("X: update 13:00\n1 running, 0 watching");
  });

  it("ends a long list after a whole stock, within Telegram's limit", () => {
    const message = Array.from({ length: 300 }, (_, i) => `AB${i}: Order block\nBuy 10.00, stop 9.00, target 12.00`).join("\n");
    const html = telegramHtml({ type: "scan_ict_swing", title: "Swing", message });
    expect(visible(html).length).toBeLessThanOrEqual(4096);
    expect(html).toMatch(/<i>Order block<\/i>\n\nand \d+ more$/);
  });

  it("keeps a published text whole, with its empty lines", () => {
    const message = `First\n\n${"a&".repeat(1700)}`;
    expect(visible(telegramHtml({ title: "t".repeat(120), message }))).toBe(`${"t".repeat(120)}\n\n${message}`);
  });

  it("cuts one endless text without cutting a tag", () => {
    const html = telegramHtml({ title: "x", message: "a&".repeat(3000) });
    expect(visible(html).length).toBeLessThanOrEqual(4096);
    expect(html).not.toMatch(/&[a-z]*$/);
    expect(visible(html)).toContain("a&a&");
  });
});
